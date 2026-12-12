import type { PrinterStatus } from './types'
import { decodeStatusFlags, DNP_QUEUE_PATTERN, hasDnpDriver, type SpoolerQueue } from './dnp/spooler'

export type DiagnosticEnv = {
  appVersion: string
  os: string
}

export type DetectionSource = 'poll' | 'inspect' | 'print'

export type DetectionSnapshot =
  | {
      ok: true
      source: DetectionSource
      printers: readonly SpoolerQueue[]
      matchedQueue: string | null
      status: PrinterStatus
    }
  | {
      ok: false
      source: DetectionSource
      helperState: 'error'
      error: string
    }

function formatPrinter(queue: SpoolerQueue): Record<string, unknown> {
  const flags = decodeStatusFlags(queue.status)
  return {
    name: queue.name,
    status: `0x${queue.status.toString(16)}`,
    flags,
    workOffline: queue.workOffline,
    isDefault: queue.isDefault ?? null,
    driverName: queue.driverName ?? null,
  }
}

/** One-line startup header written to `print.log` when the printer subsystem initializes. */
export function formatStartupDiagnostic(env: DiagnosticEnv, mode: 'windows' | 'simulated'): string {
  return `startup ${JSON.stringify({
    appVersion: env.appVersion,
    os: env.os,
    mode,
    matchRule: DNP_QUEUE_PATTERN.toString(),
  })}`
}

/**
 * Deterministic fingerprint of a detection result (excluding `source`), used to suppress
 * duplicate poll entries when nothing changed on the OS spooler.
 */
export function detectionFingerprint(snapshot: DetectionSnapshot): string {
  if (!snapshot.ok) return `err:${snapshot.error}`
  return JSON.stringify({
    matchedQueue: snapshot.matchedQueue,
    status: snapshot.status,
    printers: snapshot.printers.map((p) => [p.name, p.status, p.workOffline, p.isDefault ?? null, p.driverName ?? null]),
  })
}

/**
 * One-line structured diagnostic entry for `userData/logs/print.log`. Contains only OS/app/spooler
 * metadata — never customer names, photos, or event folders.
 */
export function formatDetectionDiagnostic(env: DiagnosticEnv, snapshot: DetectionSnapshot): string {
  if (!snapshot.ok) {
    return `detect ${JSON.stringify({
      source: snapshot.source,
      appVersion: env.appVersion,
      os: env.os,
      matchRule: DNP_QUEUE_PATTERN.toString(),
      helperState: snapshot.helperState,
      dnpDriverDetected: false,
      matchedQueue: null,
      printers: [],
      error: snapshot.error,
    })}`
  }

  return `detect ${JSON.stringify({
    source: snapshot.source,
    appVersion: env.appVersion,
    os: env.os,
    matchRule: DNP_QUEUE_PATTERN.toString(),
    helperState: 'ok',
    dnpDriverDetected: hasDnpDriver(snapshot.printers),
    matchedQueue: snapshot.matchedQueue,
    status: snapshot.status,
    printers: snapshot.printers.map(formatPrinter),
    error: null,
  })}`
}
