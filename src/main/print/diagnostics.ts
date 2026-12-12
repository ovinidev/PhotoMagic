import type { PrinterStatus } from './types'
import type { InstalledDriverInfo, SpoolerServiceInfo, UsbPrinterDevice } from './dnp/protocol'
import {
  decodeAttributeFlags,
  decodeStatusFlags,
  DNP_QUEUE_PATTERN,
  evaluateDnpMatch,
  hasDnpDriver,
  type SpoolerQueue,
} from './dnp/spooler'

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
      spoolerService?: SpoolerServiceInfo | null | undefined
      usbDevices?: readonly UsbPrinterDevice[] | undefined
      dnpDrivers?: readonly InstalledDriverInfo[] | undefined
    }
  | {
      ok: false
      source: DetectionSource
      helperState: 'error'
      error: string
    }

const MATCH_RULES = `name:${DNP_QUEUE_PATTERN.toString()} | driverName:${DNP_QUEUE_PATTERN.toString()} | pnpDeviceId:/VID_1452/i`

function formatPrinter(queue: SpoolerQueue): Record<string, unknown> {
  return {
    name: queue.name,
    shareName: queue.shareName ?? null,
    portName: queue.portName ?? null,
    portType: queue.portType ?? null,
    driverName: queue.driverName ?? null,
    driverVersion: queue.driverVersion ?? null,
    printProcessor: queue.printProcessor ?? null,
    status: `0x${queue.status.toString(16)}`,
    statusFlags: decodeStatusFlags(queue.status),
    attributes: queue.attributes != null ? `0x${queue.attributes.toString(16)}` : null,
    attributeFlags: decodeAttributeFlags(queue.attributes),
    workOffline: queue.workOffline,
    isDefault: queue.isDefault ?? null,
    queuedJobs: queue.queuedJobs ?? null,
    location: queue.location ?? null,
    comment: queue.comment ?? null,
    pnpDeviceId: queue.pnpDeviceId ?? null,
  }
}

/** One-line startup header written to `print.log` when the printer subsystem initializes. */
export function formatStartupDiagnostic(env: DiagnosticEnv, mode: 'windows' | 'simulated'): string {
  return `startup ${JSON.stringify({
    appVersion: env.appVersion,
    os: env.os,
    mode,
    matchRule: DNP_QUEUE_PATTERN.toString(),
    matchRules: MATCH_RULES,
  })}`
}

/**
 * Deterministic fingerprint of a detection result (excluding `source`), used to suppress
 * duplicate poll entries when nothing changed on the OS spooler or USB bus.
 */
export function detectionFingerprint(snapshot: DetectionSnapshot): string {
  if (!snapshot.ok) return `err:${snapshot.error}`
  return JSON.stringify({
    matchedQueue: snapshot.matchedQueue,
    status: snapshot.status,
    spoolerService: snapshot.spoolerService ?? null,
    printers: snapshot.printers.map((p) => [
      p.name,
      p.status,
      p.attributes ?? null,
      p.workOffline,
      p.isDefault ?? null,
      p.driverName ?? null,
      p.portName ?? null,
      p.queuedJobs ?? null,
    ]),
    usbDevices: (snapshot.usbDevices ?? []).map((d) => [d.deviceId ?? null, d.status ?? null, d.isDnp]),
    dnpDrivers: (snapshot.dnpDrivers ?? []).map((d) => [d.name, d.version ?? null]),
  })
}

/**
 * One-line structured diagnostic entry for `userData/logs/print.log`. Contains only OS/app/spooler/USB
 * metadata — never customer names, photos, or event folders.
 */
export function formatDetectionDiagnostic(env: DiagnosticEnv, snapshot: DetectionSnapshot): string {
  if (!snapshot.ok) {
    return `detect ${JSON.stringify({
      source: snapshot.source,
      appVersion: env.appVersion,
      os: env.os,
      matchRule: DNP_QUEUE_PATTERN.toString(),
      matchRules: MATCH_RULES,
      helperState: snapshot.helperState,
      spoolerService: null,
      dnpDriverDetected: false,
      dnpUsbDetected: false,
      matchedQueue: null,
      matchReason: null,
      matchDecisions: [],
      printers: [],
      usbDevices: [],
      dnpDrivers: [],
      error: snapshot.error,
    })}`
  }

  const evaluation = evaluateDnpMatch(snapshot.printers)
  const usbDevices = snapshot.usbDevices ?? []
  const dnpDrivers = snapshot.dnpDrivers ?? []
  const dnpDriverDetected = hasDnpDriver(snapshot.printers) || dnpDrivers.length > 0
  const dnpUsbDetected = usbDevices.some((device) => device.isDnp)

  return `detect ${JSON.stringify({
    source: snapshot.source,
    appVersion: env.appVersion,
    os: env.os,
    matchRule: DNP_QUEUE_PATTERN.toString(),
    matchRules: MATCH_RULES,
    helperState: 'ok',
    spoolerService: snapshot.spoolerService ?? null,
    dnpDriverDetected,
    dnpUsbDetected,
    matchedQueue: snapshot.matchedQueue,
    matchReason: evaluation.matchReason,
    status: snapshot.status,
    matchDecisions: evaluation.candidates,
    printers: snapshot.printers.map(formatPrinter),
    usbDevices,
    dnpDrivers,
    error: null,
  })}`
}
