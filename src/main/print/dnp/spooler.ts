import type { PrinterStatus } from '../types'

/**
 * What the Windows spooler says about a queue (DESIGN §10). `status` is `PRINTER_INFO_2.Status`
 * (the same bits as .NET's `PrintQueueStatus`); `workOffline` is the "Use printer offline" switch
 * (`PRINTER_ATTRIBUTE_WORK_OFFLINE`), `null` when it could not be read.
 */
export type SpoolerQueue = {
  name: string
  status: number
  workOffline: boolean | null
  isDefault?: boolean | null | undefined
  driverName?: string | null | undefined
  driverVersion?: string | null | undefined
  shareName?: string | null | undefined
  portName?: string | null | undefined
  portType?: string | null | undefined
  printProcessor?: string | null | undefined
  attributes?: number | null | undefined
  queuedJobs?: number | null | undefined
  location?: string | null | undefined
  comment?: string | null | undefined
  pnpDeviceId?: string | null | undefined
}

/** The match rule used to pick the DNP DS-RX1 queue (RF11): queue name, driverName, or DNP USB VID_1452. */
export const DNP_QUEUE_PATTERN = /DS-RX1/i

/** Broad pattern to spot any DNP driver or queue even if renamed. */
const DNP_DRIVER_PATTERN = /DNP|DS-RX1/i

/** DNP (Dai Nippon Printing) USB Vendor ID. */
const DNP_USB_VID_PATTERN = /VID_1452/i

/** `PRINTER_ATTRIBUTE_*` bits from winspool.h. */
export const PRINTER_ATTRIBUTES = {
  queued: 0x1,
  direct: 0x2,
  default: 0x4,
  shared: 0x8,
  network: 0x10,
  hidden: 0x20,
  local: 0x40,
  enableDevq: 0x80,
  keepPrintedJobs: 0x100,
  doCompleteFirst: 0x200,
  workOffline: 0x400,
  enableBidi: 0x800,
  rawOnly: 0x1000,
  published: 0x2000,
} as const

/** `PRINTER_STATUS_*` bits from winspool.h. */
export const PRINTER_STATUS = {
  paused: 0x1,
  error: 0x2,
  pendingDeletion: 0x4,
  paperJam: 0x8,
  paperOut: 0x10,
  manualFeed: 0x20,
  paperProblem: 0x40,
  offline: 0x80,
  ioActive: 0x100,
  busy: 0x200,
  printing: 0x400,
  outputBinFull: 0x800,
  notAvailable: 0x1000,
  waiting: 0x2000,
  processing: 0x4000,
  initializing: 0x8000,
  warmingUp: 0x10000,
  tonerLow: 0x20000,
  noToner: 0x40000,
  pagePunt: 0x80000,
  userIntervention: 0x100000,
  outOfMemory: 0x200000,
  doorOpen: 0x400000,
  serverUnknown: 0x800000,
  powerSave: 0x1000000,
} as const

export type MatchCandidate = {
  name: string
  driverName: string | null
  portName: string | null
  accepted: boolean
  reason: string
}

export type DnpMatchEvaluation = {
  queue: string | null
  matchReason: string | null
  candidates: MatchCandidate[]
}

function matchQueueRule(queue: Pick<SpoolerQueue, 'name' | 'driverName' | 'pnpDeviceId'>): { priority: number; reason: string } | null {
  if (DNP_QUEUE_PATTERN.test(queue.name)) return { priority: 1, reason: 'name matches /DS-RX1/i' }
  if (queue.driverName != null && DNP_QUEUE_PATTERN.test(queue.driverName)) return { priority: 2, reason: 'driverName matches /DS-RX1/i' }
  if (queue.pnpDeviceId != null && DNP_USB_VID_PATTERN.test(queue.pnpDeviceId)) return { priority: 3, reason: 'pnpDeviceId matches DNP VID_1452' }
  return null
}

/**
 * Evaluates every reported queue against the DS-RX1 match rules (queue name, driverName, or DNP
 * USB VID_1452) and returns the winning queue plus per-candidate reasons for diagnostic logs.
 */
/** Windows duplicate queue suffix created when a USB printer is plugged into another port. */
const DUPLICATE_QUEUE_PATTERN = /\((?:copy|copiar|cópia)\s+\d+\)\s*$/i

export type MatchableQueue = Pick<SpoolerQueue, 'name' | 'driverName' | 'portName' | 'pnpDeviceId' | 'isDefault' | 'queuedJobs'> & {
  status?: number | undefined
  workOffline?: boolean | null | undefined
}

function isQueueOffline(queue: MatchableQueue): boolean {
  const status = queue.status ?? 0
  return Boolean(queue.workOffline) || (status & (PRINTER_STATUS.offline | PRINTER_STATUS.notAvailable)) !== 0
}

function isBetterCandidate(
  candidate: { queue: MatchableQueue; priority: number },
  current: { queue: MatchableQueue; priority: number },
): boolean {
  const candidateOffline = isQueueOffline(candidate.queue) ? 1 : 0
  const currentOffline = isQueueOffline(current.queue) ? 1 : 0
  if (candidateOffline !== currentOffline) return candidateOffline < currentOffline

  if (candidate.priority !== current.priority) return candidate.priority < current.priority

  const candidateDefault = candidate.queue.isDefault ? 0 : 1
  const currentDefault = current.queue.isDefault ? 0 : 1
  if (candidateDefault !== currentDefault) return candidateDefault < currentDefault

  const candidateDuplicate = DUPLICATE_QUEUE_PATTERN.test(candidate.queue.name) ? 1 : 0
  const currentDuplicate = DUPLICATE_QUEUE_PATTERN.test(current.queue.name) ? 1 : 0
  if (candidateDuplicate !== currentDuplicate) return candidateDuplicate < currentDuplicate

  const candidateJobs = candidate.queue.queuedJobs ?? 0
  const currentJobs = current.queue.queuedJobs ?? 0
  if (candidateJobs !== currentJobs) return candidateJobs < currentJobs

  return false
}

export function evaluateDnpMatch(queues: readonly MatchableQueue[]): DnpMatchEvaluation {
  let best: { queue: MatchableQueue; priority: number; reason: string } | null = null
  const evaluated = queues.map((queue) => {
    const hit = matchQueueRule(queue)
    if (hit && (!best || isBetterCandidate({ queue, priority: hit.priority }, best))) {
      best = { queue, priority: hit.priority, reason: hit.reason }
    }
    return { queue, hit }
  })

  const winnerName = best ? (best as { queue: MatchableQueue }).queue.name : null
  const winnerReason = best ? (best as { reason: string }).reason : null
  const candidates: MatchCandidate[] = evaluated.map(({ queue, hit }) => ({
    name: queue.name,
    driverName: queue.driverName ?? null,
    portName: queue.portName ?? null,
    accepted: queue.name === winnerName && hit !== null,
    reason: hit
      ? queue.name === winnerName
        ? hit.reason
        : `matched (${hit.reason}) but superseded by ${winnerName}`
      : 'name, driverName and pnpDeviceId did not match /DS-RX1/i or VID_1452',
  }))

  return { queue: winnerName, matchReason: winnerReason, candidates }
}

/** The queue name the app prints to: matches `DS-RX1` in queue name or driverName, or DNP VID_1452. */
export function pickDnpQueue(queues: readonly MatchableQueue[]): string | null {
  return evaluateDnpMatch(queues).queue
}

/** True when any reported queue name, driver name, or PnP ID mentions DNP or DS-RX1. */
export function hasDnpDriver(queues: readonly Pick<SpoolerQueue, 'name' | 'driverName' | 'pnpDeviceId'>[]): boolean {
  return queues.some(
    (queue) =>
      DNP_DRIVER_PATTERN.test(queue.name) ||
      (queue.driverName != null && DNP_DRIVER_PATTERN.test(queue.driverName)) ||
      (queue.pnpDeviceId != null && DNP_USB_VID_PATTERN.test(queue.pnpDeviceId)),
  )
}

/** Human-readable names of every set `PRINTER_STATUS_*` bit, for diagnostic logs. */
export function decodeStatusFlags(status: number): string[] {
  return Object.entries(PRINTER_STATUS)
    .filter(([, bit]) => (status & bit) !== 0)
    .map(([name]) => name)
}

/** Human-readable names of every set `PRINTER_ATTRIBUTE_*` bit, for diagnostic logs. */
export function decodeAttributeFlags(attributes: number | null | undefined): string[] {
  if (attributes == null) return []
  return Object.entries(PRINTER_ATTRIBUTES)
    .filter(([, bit]) => (attributes & bit) !== 0)
    .map(([name]) => name)
}

/** Flags that stop a sheet from coming out but are none of the named states. English, for the log and the detail. */
const ERROR_FLAGS: ReadonlyArray<[number, string]> = [
  [PRINTER_STATUS.paperJam, 'paper jam'],
  [PRINTER_STATUS.doorOpen, 'door open'],
  [PRINTER_STATUS.paperProblem, 'paper problem'],
  [PRINTER_STATUS.outputBinFull, 'output bin full'],
  [PRINTER_STATUS.outOfMemory, 'out of memory'],
  [PRINTER_STATUS.userIntervention, 'user intervention'],
  [PRINTER_STATUS.pendingDeletion, 'pending deletion'],
  [PRINTER_STATUS.error, 'error'],
]

/**
 * Maps the spooler's flags to what the UI says. Powered off and unplugged reach Windows as
 * `OFFLINE` or `NOT_AVAILABLE` (or the queue set to work offline). `NO_TONER` is the only
 * consumable flag the spooler has, so for a dye-sub printer it is read as out of ribbon. Busy,
 * printing, warming up and power save are not errors. No flag at all is `ready`: that is what the
 * spooler reports, and whether the DS-RX1 driver fills paper and ribbon at all is checked on the
 * device (DESIGN §10). `SERVER_UNKNOWN` means the spooler itself does not know.
 */
export function statusFromSpooler(queue: Pick<SpoolerQueue, 'status' | 'workOffline'>): PrinterStatus {
  const has = (flag: number) => (queue.status & flag) !== 0
  if (has(PRINTER_STATUS.serverUnknown)) return { kind: 'unknown', detail: 'spooler reports server unknown' }
  if (queue.workOffline || has(PRINTER_STATUS.offline) || has(PRINTER_STATUS.notAvailable)) return { kind: 'offline' }
  if (has(PRINTER_STATUS.paperOut)) return { kind: 'no-paper' }
  if (has(PRINTER_STATUS.noToner)) return { kind: 'no-ribbon' }
  const errors = ERROR_FLAGS.filter(([flag]) => has(flag)).map(([, name]) => name)
  if (errors.length > 0) return { kind: 'error', detail: errors.join(', ') }
  if (has(PRINTER_STATUS.paused)) return { kind: 'paused' }
  return { kind: 'ready' }
}

/** The status of the DS-RX1 among every queue the spooler listed. */
export function dnpStatus(queues: readonly SpoolerQueue[]): { queue: string | null; status: PrinterStatus } {
  const name = pickDnpQueue(queues)
  const queue = queues.find((candidate) => candidate.name === name)
  if (!queue) return { queue: null, status: { kind: 'not-found' } }
  return { queue: queue.name, status: statusFromSpooler(queue) }
}
