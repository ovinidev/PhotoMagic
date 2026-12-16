import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { arch, platform, release } from 'node:os'
import { join, win32 } from 'node:path'
import helperScript from './dnp/dnp-helper.ps1?raw'
import { createHelperBridge, type HelperBridge } from './dnp/bridge'
import { describePreferences, type Capabilities } from './dnp/capabilities'
import { capabilitiesResponseSchema, helperCommand, listResponseSchema, preferencesResponseSchema, printResponseSchema, type HelperRequest } from './dnp/protocol'
import { dnpStatus, statusFromSpooler } from './dnp/spooler'
import {
  detectionFingerprint,
  formatDetectionDiagnostic,
  type DetectionSnapshot,
  type DetectionSource,
  type DiagnosticEnv,
} from './diagnostics'
import type { PrintFailure, Printer, PrinterStatus, PrintResult } from './types'

/**
 * The DS-RX1 on the Windows spooler (DESIGN §10). A long-lived Windows PowerShell 5.1 helper does
 * the Windows part: list the queues with their status, read the queue's PrintCapabilities, and
 * print the montage silently on the queue's saved preferences, where the driver holds the 2" cut
 * and the paper. Everything that decides something lives here and in
 * `dnp/`, as plain TypeScript with tests.
 */

const TIMEOUTS: Record<HelperRequest['action'], number> = {
  // The first request also loads System.Printing; later ones answer in well under a second.
  list: 20_000,
  capabilities: 30_000,
  print: 120_000,
  preferences: 30_000,
}

/** States in which nothing is spooled: the sheet would sit in the Windows queue instead of coming out. */
const BLOCKING: Partial<Record<PrinterStatus['kind'], PrintFailure>> = {
  offline: 'offline',
  'no-paper': 'no-paper',
  'no-ribbon': 'no-ribbon',
  paused: 'paused',
  error: 'printer-error',
  'not-found': 'not-found',
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

function blocked(status: PrinterStatus): PrintResult | null {
  const reason = BLOCKING[status.kind]
  if (!reason) return null
  return { ok: false, reason, detail: 'detail' in status ? status.detail : `spooler: ${status.kind}` }
}

const defaultEnv = (): DiagnosticEnv => ({
  appVersion: 'unknown',
  os: `${platform()} ${release()} (${arch()})`,
})

/** How long a `ready` status from a recent poll can be reused to skip a redundant pre-print `list`. */
const FRESH_READY_MS = 15_000

/** The printer over any helper bridge; the tests hand in a fake one. */
export function createDnpPrinter({
  bridge,
  log = () => {},
  env = defaultEnv(),
  now = () => Date.now(),
}: {
  bridge: Pick<HelperBridge, 'request'> & Partial<Pick<HelperBridge, 'isRunning'>>
  log?: (line: string) => void
  env?: DiagnosticEnv | undefined
  now?: () => number
}): Printer {
  /** PrintCapabilities do not change while the app runs; a failed print drops the cache anyway. */
  const capabilitiesCache = new Map<string, Capabilities>()
  let lastFingerprint: string | null = null
  let lastReady: { queue: string; at: number } | null = null

  const logDetection = (snapshot: DetectionSnapshot, force: boolean) => {
    const fp = detectionFingerprint(snapshot)
    if (!force && lastFingerprint === fp) return
    lastFingerprint = fp
    log(formatDetectionDiagnostic(env, snapshot))
  }

  const readStatus = async (source: DetectionSource, forceLog = false, diagnostics = false) => {
    try {
      const request: HelperRequest = diagnostics ? { action: 'list', diagnostics: true } : { action: 'list' }
      const response = listResponseSchema.parse(await bridge.request(request))
      if (!response.ok) throw new Error(`${response.stage}: ${response.message}`)
      const result = dnpStatus(response.printers)
      if (result.queue && result.status.kind === 'ready') {
        lastReady = { queue: result.queue, at: now() }
      } else {
        lastReady = null
      }
      logDetection(
        {
          ok: true,
          source,
          printers: response.printers,
          matchedQueue: result.queue,
          status: result.status,
          spoolerService: response.spoolerService,
          usbDevices: response.usbDevices,
          dnpDrivers: response.dnpDrivers,
        },
        forceLog,
      )
      return { ...result, durationMs: response.durationMs }
    } catch (error) {
      lastReady = null
      logDetection({ ok: false, source, helperState: 'error', error: message(error) }, forceLog)
      throw error
    }
  }

  const readCapabilities = async (queue: string): Promise<Capabilities | { error: PrintResult }> => {
    const cached = capabilitiesCache.get(queue)
    if (cached) return cached
    const response = capabilitiesResponseSchema.parse(await bridge.request({ action: 'capabilities', printer: queue }))
    if (!response.ok) {
      return { error: { ok: false, reason: response.stage === 'not-found' ? 'not-found' : 'failed', detail: `capabilities: ${response.message}` } }
    }
    const capabilities = { features: response.features }
    capabilitiesCache.set(queue, capabilities)
    return capabilities
  }

  /** After a send that failed, the spooler may now say why; if it does not, say the driver did not report it. */
  const explain = async (detail: string): Promise<PrintResult> => {
    try {
      const { status } = await readStatus('print', true, true)
      const known = blocked(status)
      if (known) return { ...known, detail } as PrintResult
    } catch {
      // The status is what we could not read; fall through.
    }
    return { ok: false, reason: 'unreported', detail }
  }

  const print = async (ticket: Parameters<Printer['print']>[0]): Promise<PrintResult> => {
    const printStart = now()
    let helperStartMs = 0
    let statusMs = 0
    let statusSource: 'cache' | 'live' = 'live'
    let queue: string | null = null

    const cached = lastReady && now() - lastReady.at <= FRESH_READY_MS ? lastReady : null
    if (cached) {
      queue = cached.queue
      statusSource = 'cache'
    } else {
      const wasCold = bridge.isRunning ? !bridge.isRunning() : false
      const statusStart = now()
      let current: Awaited<ReturnType<typeof readStatus>>
      try {
        current = await readStatus('print', true, false)
      } catch (error) {
        return { ok: false, reason: 'failed', detail: `could not read the printers: ${message(error)}` }
      }
      statusMs = Math.max(0, Math.round(now() - statusStart))
      if (wasCold && current.durationMs !== undefined) {
        helperStartMs += Math.max(0, Math.round(statusMs - current.durationMs))
      }
      if (!current.queue) return { ok: false, reason: 'not-found', detail: 'no queue matching DS-RX1 (name, driverName, or DNP USB)' }
      const stop = blocked(current.status)
      if (stop) return stop
      // `unknown` goes ahead: the spooler not knowing is not a reason to keep the guests waiting.
      queue = current.queue
    }

    const sendPrint = async (targetQueue: string) => {
      const wasCold = bridge.isRunning ? !bridge.isRunning() : false
      const ipcStart = now()
      const response = printResponseSchema.parse(
        await bridge.request({
          action: 'print',
          printer: targetQueue,
          jpegPath: ticket.jpegPath,
          copies: ticket.copies,
          documentName: `Foto Mágica ${win32.basename(ticket.jpegPath)}`,
        }),
      )
      const ipcMs = Math.max(0, Math.round(now() - ipcStart))
      if (wasCold && response.durationMs !== undefined) {
        helperStartMs += Math.max(0, Math.round(ipcMs - response.durationMs))
      }
      return { response, ipcMs }
    }

    let { response, ipcMs } = await sendPrint(queue)

    if (!response.ok && statusSource === 'cache' && (response.stage === 'blocked' || response.stage === 'not-found')) {
      lastReady = null
      const refreshStart = now()
      try {
        const refreshed = await readStatus('print', true, true)
        statusMs += Math.max(0, Math.round(now() - refreshStart))
        statusSource = 'live'
        if (!refreshed.queue) return { ok: false, reason: 'not-found', detail: 'no queue matching DS-RX1 (name, driverName, or DNP USB)' }
        const stop = blocked(refreshed.status)
        if (stop) return stop
        if (refreshed.queue !== queue) {
          queue = refreshed.queue
          ;({ response, ipcMs } = await sendPrint(queue))
        }
      } catch (error) {
        return { ok: false, reason: 'failed', detail: `could not read the printers: ${message(error)}` }
      }
    }

    if (response.ok) {
      lastReady = { queue, at: now() }
      const renderMs = ticket.timings?.renderMs
      const saveMs = ticket.timings?.saveMs
      const totalMs = Math.max(0, Math.round(now() - printStart)) + (renderMs ?? 0) + (saveMs ?? 0)
      const stages: string[] = []
      if (renderMs !== undefined) stages.push(`render=${Math.round(renderMs)}ms`)
      if (saveMs !== undefined) stages.push(`save=${Math.round(saveMs)}ms`)
      stages.push(`status=${statusMs}ms(${statusSource})`)
      stages.push(`helperStart=${helperStartMs}ms`)
      if (response.timings) {
        stages.push(`queue=${Math.round(response.timings.queueMs)}ms`)
        stages.push(`spoolSubmit=${Math.round(response.timings.spoolSubmitMs)}ms`)
        stages.push(`spoolWaitMs=${Math.round(response.timings.spoolWaitMs)}ms`)
      } else {
        stages.push(`printIpc=${ipcMs}ms`)
      }
      stages.push(`total=${totalMs}ms`)
      const waitNote = response.spoolWait ? `, spoolWait=${response.spoolWait}` : ''
      log(`printed ×${ticket.copies} on ${queue}, page ${response.page.width}x${response.page.height}${waitNote}, ${stages.join(', ')}`)
      return { ok: true }
    }

    lastReady = null
    capabilitiesCache.delete(queue)
    switch (response.stage) {
      case 'blocked': {
        if (response.status !== undefined) {
          const stop = blocked(statusFromSpooler({ status: response.status, workOffline: response.workOffline ?? null }))
          if (stop) return stop
        }
        return explain(response.message)
      }
      case 'rejected':
        return { ok: false, reason: response.role === 'cut' ? 'cut-unavailable' : 'failed', detail: response.message }
      case 'not-found':
        return { ok: false, reason: 'not-found', detail: response.message }
      case 'page':
        return { ok: false, reason: 'failed', detail: response.message }
      case 'spool':
      case 'exception':
        return explain(response.message)
    }
  }

  const inspect: Printer['inspect'] = async () => {
    try {
      const { queue, status } = await readStatus('inspect', true, true)
      if (!queue) return { queue: null, preferences: null, detail: 'Nenhuma impressora com DS-RX1 no nome.' }
      if (status.kind === 'offline') {
        return { queue: null, preferences: null, detail: 'Impressora DS-RX1 está desconectada ou offline.' }
      }
      const capabilities = await readCapabilities(queue)
      if ('error' in capabilities) return { queue, preferences: null, detail: capabilities.error.ok ? null : capabilities.error.detail }
      const response = preferencesResponseSchema.parse(await bridge.request({ action: 'preferences', printer: queue }))
      if (!response.ok) return { queue, preferences: null, detail: `${response.stage}: ${response.message}` }
      return { queue, preferences: describePreferences(capabilities, response.selections), detail: null }
    } catch (error) {
      return { queue: null, preferences: null, detail: message(error) }
    }
  }

  return {
    inspect,
    status: async () => {
      try {
        return (await readStatus('poll')).status
      } catch (error) {
        return { kind: 'unknown', detail: message(error) }
      }
    },
    print: async (ticket) => {
      try {
        return await print(ticket)
      } catch (error) {
        // The helper died, timed out or answered something unexpected.
        return explain(message(error))
      }
    },
  }
}

/**
 * The real thing: writes the helper script under `helperDir` and starts Windows PowerShell on the
 * first request. Lines go to the console and to `file` (`userData/logs/print.log`). `dispose` stops
 * the helper when the app quits.
 */
export function createWindowsDnpPrinter({
  helperDir,
  file = () => {},
  env,
}: {
  helperDir: string
  file?: (line: string) => void
  env?: DiagnosticEnv
}): Printer & { dispose: () => void } {
  const scriptPath = join(helperDir, 'dnp-helper.ps1')
  let written = false
  const log = (line: string) => {
    console.info(`[print] ${line}`)
    file(line)
  }

  const bridge = createHelperBridge({
    timeoutMs: (request) => TIMEOUTS[request.action],
    spawn: () => {
      if (!written) {
        mkdirSync(helperDir, { recursive: true })
        // Rewritten on every launch, so an update always runs its own script.
        writeFileSync(scriptPath, helperScript, 'utf8')
        written = true
      }
      const { file, args } = helperCommand(scriptPath, process.env['SystemRoot'] ?? 'C:\\Windows')
      const child = spawn(file, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => log(`helper: ${chunk.trim()}`))
      return child
    },
  })

  return { ...createDnpPrinter({ bridge, log, env }), dispose: bridge.dispose }
}
