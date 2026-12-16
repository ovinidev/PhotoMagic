import type { PrintFailureReason, PrinterStatus } from '@shared/ipc'
import type { PrinterReport } from '@shared/printerSettings'

/** Printer interface (DESIGN §10). Only `src/main/print/` knows the driver, the spooler or the simulation. */

export type { PrinterStatus }

export type PrintTicketTimings = {
  renderMs?: number
  saveMs?: number
}

export type PrintTicket = {
  jpegPath: string
  copies: number
  timings?: PrintTicketTimings
}

export type PrintResult =
  | { ok: true }
  | { ok: false; reason: PrintFailure; detail: string }

/** Every failure reason except `save-failed`, which belongs to the session (the JPG was not written). */
export type PrintFailure = Exclude<PrintFailureReason, 'save-failed'>

export type Printer = {
  status: () => Promise<PrinterStatus>
  print: (ticket: PrintTicket) => Promise<PrintResult>
  /** Reads the queue and its saved Windows printing preferences; changes nothing. */
  inspect: () => Promise<PrinterReport>
}

/** The ticket for a montage; paper size and 2" cut come from the Windows printer driver preferences. */
export function ticketFor(jpegPath: string, copies: number, timings?: PrintTicketTimings): PrintTicket {
  return timings ? { jpegPath, copies, timings } : { jpegPath, copies }
}