import { describe, expect, it, vi } from 'vitest'
import { PSK } from './dnp/capabilities'
import type { HelperRequest } from './dnp/protocol'
import { PRINTER_STATUS } from './dnp/spooler'
import { createDnpPrinter } from './WindowsDnpPrinter'
import { ticketFor } from './types'

const DNP = 'urn:dnp'
const QUEUE = 'DNP DS-RX1'
const JPEG = 'C:\\Users\\Op\\Desktop\\Festa\\21-45-08.jpg'

const option = (ns: string, name: string, displayName: string | null = null, scored: Record<string, number> = {}) => ({ ns, name, displayName, scored })

const FEATURES = [
  { ns: DNP, name: 'Cut', displayName: '2inch cut', options: [option(DNP, 'Off', 'Disable'), option(DNP, 'On', 'Enable (Printer V.1.10 or later)')] },
  { ns: PSK, name: 'PageMediaSize', displayName: null, options: [option(DNP, 'PC_6x4', '(6x4)', { MediaSizeWidth: 152_400, MediaSizeHeight: 101_600 })] },
  { ns: PSK, name: 'PageOrientation', displayName: null, options: [option(PSK, 'Portrait'), option(PSK, 'Landscape')] },
]

type Script = {
  status?: number | (() => number)
  queues?: string[]
  features?: typeof FEATURES
  print?: Record<string, unknown> | (() => never)
}

/** A bridge that answers like the helper would, and records every request. */
function fakeBridge(script: Script = {}) {
  const requests: HelperRequest[] = []
  const request = vi.fn(async (req: HelperRequest): Promise<unknown> => {
    requests.push(req)
    switch (req.action) {
      case 'list': {
        const status = typeof script.status === 'function' ? script.status() : (script.status ?? 0)
        return { ok: true, printers: (script.queues ?? ['Microsoft Print to PDF', QUEUE]).map((name) => ({ name, status: name === QUEUE ? status : 0, workOffline: false })) }
      }
      case 'capabilities':
        return { ok: true, features: script.features ?? FEATURES }
      case 'print':
        if (typeof script.print === 'function') return script.print()
        return script.print ?? { ok: true, page: { width: 615, height: 413 } }
      case 'preferences':
        return {
          ok: true,
          selections: [
            { feature: { ns: PSK, name: 'PageMediaSize' }, option: { ns: DNP, name: 'PC_6x4' } },
            { feature: { ns: PSK, name: 'PageOrientation' }, option: { ns: PSK, name: 'Portrait' } },
            { feature: { ns: DNP, name: 'Cut' }, option: { ns: DNP, name: 'On' } },
          ],
        }
    }
  })
  return { bridge: { request }, requests }
}

const printRequests = (requests: HelperRequest[]) => requests.filter((req) => req.action === 'print')

describe('WindowsDnpPrinter print (RF11)', () => {
  it('sends the JPG to the DS-RX1 queue using Windows driver preferences as-is, N copies', async () => {
    const { bridge, requests } = fakeBridge()
    const printer = createDnpPrinter({ bridge })
    expect(await printer.print(ticketFor(JPEG, 3))).toEqual({ ok: true })
    expect(printRequests(requests)).toEqual([
      {
        action: 'print',
        printer: QUEUE,
        jpegPath: JPEG,
        copies: 3,
        documentName: 'Foto Mágica 21-45-08.jpg',
      },
    ])
    expect(requests.filter((req) => req.action === 'capabilities')).toHaveLength(0)
  })

  it('logs spoolWait status and per-stage timings when printing', async () => {
    const logs: string[] = []
    let clock = 1_000
    const { bridge } = fakeBridge({
      print: {
        ok: true,
        page: { width: 615, height: 413 },
        spoolWait: 'completed',
        timings: { queueMs: 5, spoolSubmitMs: 140, spoolWaitMs: 11_200 },
        durationMs: 11_345,
      },
    })
    const printer = createDnpPrinter({
      bridge: {
        request: async (req) => {
          clock += req.action === 'list' ? 12 : 11_350
          return bridge.request(req)
        },
        isRunning: () => true,
      },
      log: (line) => logs.push(line),
      now: () => clock,
    })
    expect(await printer.print(ticketFor(JPEG, 1, { renderMs: 185, saveMs: 22 }))).toEqual({ ok: true })
    const printedLine = logs.find((line) => line.startsWith('printed '))
    expect(printedLine).toBeDefined()
    expect(printedLine).toContain('spoolWait=completed')
    expect(printedLine).toContain('render=185ms')
    expect(printedLine).toContain('save=22ms')
    expect(printedLine).toContain('status=12ms(live)')
    expect(printedLine).toContain('helperStart=0ms')
    expect(printedLine).toContain('queue=5ms')
    expect(printedLine).toContain('spoolSubmit=140ms')
    expect(printedLine).toContain('spoolWaitMs=11200ms')
    expect(printedLine).toMatch(/total=\d+ms/)
  })

  it('reuses a fresh ready status from poll to skip the redundant pre-print list, and refreshes when stale', async () => {
    let clock = 10_000
    const logs: string[] = []
    const { bridge, requests } = fakeBridge({
      print: { ok: true, page: { width: 615, height: 413 }, spoolWait: 'completed', timings: { queueMs: 3, spoolSubmitMs: 90, spoolWaitMs: 9_000 } },
    })
    const printer = createDnpPrinter({ bridge, log: (line) => logs.push(line), now: () => clock })

    expect(await printer.status()).toEqual({ kind: 'ready' })
    expect(requests.filter((r) => r.action === 'list')).toHaveLength(1)
    expect(requests[0]).toEqual({ action: 'list' })

    // 4 seconds later: cache is fresh, so print skips `list`.
    clock += 4_000
    expect(await printer.print(ticketFor(JPEG, 1))).toEqual({ ok: true })
    expect(requests.filter((r) => r.action === 'list')).toHaveLength(1)
    expect(logs.some((line) => line.includes('status=0ms(cache)'))).toBe(true)

    // 20 seconds later: cache is stale, so print refreshes `list`.
    clock += 20_000
    expect(await printer.print(ticketFor(JPEG, 1))).toEqual({ ok: true })
    expect(requests.filter((r) => r.action === 'list')).toHaveLength(2)
  })

  it('falls back to diagnostic list and alternate online queue when cached queue reports blocked', async () => {
    let clock = 10_000
    const requests: HelperRequest[] = []
    let listCall = 0
    const request = vi.fn(async (req: HelperRequest): Promise<unknown> => {
      requests.push(req)
      if (req.action === 'list') {
        listCall++
        if (listCall === 1) {
          return { ok: true, printers: [{ name: 'DS-RX1', status: 0, workOffline: false, isDefault: true }] }
        }
        return {
          ok: true,
          printers: [
            { name: 'DS-RX1', status: 0, workOffline: true, isDefault: true },
            { name: 'DS-RX1 (Copiar 1)', status: 0, workOffline: false, isDefault: false },
          ],
        }
      }
      if (req.action === 'print' && req.printer === 'DS-RX1') {
        return { ok: false, stage: 'blocked', status: 0, workOffline: true, message: 'spooler queue blocked' }
      }
      return { ok: true, page: { width: 615, height: 413 }, spoolWait: 'completed' }
    })

    const printer = createDnpPrinter({ bridge: { request }, now: () => clock })
    expect(await printer.status()).toEqual({ kind: 'ready' })
    clock += 2_000
    expect(await printer.print(ticketFor(JPEG, 1))).toEqual({ ok: true })
    expect(requests).toEqual([
      { action: 'list' },
      { action: 'print', printer: 'DS-RX1', jpegPath: JPEG, copies: 1, documentName: 'Foto Mágica 21-45-08.jpg' },
      { action: 'list', diagnostics: true },
      { action: 'print', printer: 'DS-RX1 (Copiar 1)', jpegPath: JPEG, copies: 1, documentName: 'Foto Mágica 21-45-08.jpg' },
    ])
  })

  it('requests full diagnostics on inspect, and lightweight list on status poll', async () => {
    const { bridge, requests } = fakeBridge()
    const printer = createDnpPrinter({ bridge })
    await printer.status()
    await printer.inspect()
    expect(requests[0]).toEqual({ action: 'list' })
    expect(requests[1]).toEqual({ action: 'list', diagnostics: true })
  })
})

describe('WindowsDnpPrinter refuses before spooling', () => {
  it.each([
    [PRINTER_STATUS.offline, 'offline'],
    [PRINTER_STATUS.paperOut, 'no-paper'],
    [PRINTER_STATUS.noToner, 'no-ribbon'],
    [PRINTER_STATUS.paused, 'paused'],
    [PRINTER_STATUS.paperJam, 'printer-error'],
  ] as const)('spooler flag %i is %s, and nothing is printed', async (status, reason) => {
    const { bridge, requests } = fakeBridge({ status })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toMatchObject({ ok: false, reason })
    expect(printRequests(requests)).toEqual([])
  })

  it('is not-found without a DS-RX1 queue', async () => {
    const { bridge, requests } = fakeBridge({ queues: ['HP LaserJet'] })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toMatchObject({ ok: false, reason: 'not-found' })
    expect(printRequests(requests)).toEqual([])
  })
})

describe('WindowsDnpPrinter after the helper answers', () => {
  it('a page mismatch is a plain failure', async () => {
    const { bridge } = fakeBridge({ print: { ok: false, stage: 'page', message: 'driver page is 413x615' } })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toMatchObject({ ok: false, reason: 'failed' })
  })

  it('a spool error with the paper now out says no paper', async () => {
    let calls = 0
    const { bridge } = fakeBridge({ status: () => (calls++ === 0 ? 0 : PRINTER_STATUS.paperOut), print: { ok: false, stage: 'spool', message: 'The printer is out of paper' } })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toEqual({ ok: false, reason: 'no-paper', detail: 'The printer is out of paper' })
  })

  it('a spool error with no flag says the driver did not report why', async () => {
    const { bridge } = fakeBridge({ print: { ok: false, stage: 'spool', message: 'Win32Exception 0x6BA' } })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toEqual({ ok: false, reason: 'unreported', detail: 'Win32Exception 0x6BA' })
  })

  it('a helper that dies mid-print is unreported, not a crash', async () => {
    const { bridge } = fakeBridge({
      print: () => {
        throw new Error('print helper exited (1)')
      },
    })
    expect(await createDnpPrinter({ bridge }).print(ticketFor(JPEG, 1))).toMatchObject({ ok: false, reason: 'unreported', detail: 'print helper exited (1)' })
  })
})

describe('WindowsDnpPrinter status (RNF10)', () => {
  it('maps the DS-RX1 queue flags', async () => {
    expect(await createDnpPrinter({ bridge: fakeBridge({ status: PRINTER_STATUS.noToner }).bridge }).status()).toEqual({ kind: 'no-ribbon' })
    expect(await createDnpPrinter({ bridge: fakeBridge({ queues: [] }).bridge }).status()).toEqual({ kind: 'not-found' })
  })

  it('says unknown, with the reason, when the helper cannot answer', async () => {
    const bridge = { request: vi.fn(async () => Promise.reject(new Error('ENOENT powershell.exe'))) }
    expect(await createDnpPrinter({ bridge }).status()).toEqual({ kind: 'unknown', detail: 'ENOENT powershell.exe' })
  })
})

describe('WindowsDnpPrinter inspect (printer screen)', () => {
  it('reads the queue and its saved preferences in the driver words, and prints nothing', async () => {
    const { bridge, requests } = fakeBridge()
    expect(await createDnpPrinter({ bridge }).inspect()).toEqual({
      queue: QUEUE,
      preferences: { paper: '(6x4)', orientation: 'Portrait', cut: 'Enable (Printer V.1.10 or later)' },
      detail: null,
    })
    expect(requests.map((request) => request.action)).toEqual(['list', 'capabilities', 'preferences'])
  })

  it('says there is no DS-RX1 when no queue has the name', async () => {
    const { bridge } = fakeBridge({ queues: ['Microsoft Print to PDF'] })
    expect(await createDnpPrinter({ bridge }).inspect()).toMatchObject({ queue: null, preferences: null })
  })

  it('reports disconnected and skips reading preferences when the DS-RX1 queue is offline', async () => {
    const { bridge, requests } = fakeBridge({ status: PRINTER_STATUS.offline })
    expect(await createDnpPrinter({ bridge }).inspect()).toEqual({
      queue: null,
      preferences: null,
      detail: 'Impressora DS-RX1 está desconectada ou offline.',
    })
    expect(requests.map((request) => request.action)).toEqual(['list'])
  })
})

