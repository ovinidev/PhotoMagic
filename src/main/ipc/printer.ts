import { IPC_CHANNELS, type PrinterStatus } from '@shared/ipc'
import type { Printer, PrinterMonitor } from '../print'
import { broadcast, handleInvoke } from './handle'

/**
 * `printer:*` (DESIGN §4, §10): a fresh status read (changes are pushed with
 * `printer:status-changed`) and a read of the queue and its saved Windows preferences that changes
 * nothing.
 */
export function registerPrinterHandlers(deps: {
  printerMonitor: PrinterMonitor
  printer: Printer
}): void {
  handleInvoke(IPC_CHANNELS.printerStatus, () => deps.printerMonitor.refresh())
  handleInvoke(IPC_CHANNELS.printerInspect, () => deps.printer.inspect())
}

/** Pushes every printer status change to both windows. */
export function broadcastPrinterStatus(status: PrinterStatus): void {
  broadcast(IPC_CHANNELS.printerStatusChanged, status)
}