import { IPC_CHANNELS, type GalleryReprintResult } from '@shared/ipc'
import { listMontages, montagePath, readMontage } from '../gallery'
import { ticketFor, type Printer } from '../print'
import type { Session } from '../session'
import { broadcast, handleInvoke } from './handle'

/** Single-flight gallery reprint handler: rejects concurrent reprints while a print job is already active. */
export function createGalleryReprinter(
  deps: { session: Pick<Session, 'openEvent' | 'state'>; printer: Pick<Printer, 'print'> },
): (fileName: string) => Promise<GalleryReprintResult> {
  let reprinting = false

  return async (fileName: string): Promise<GalleryReprintResult> => {
    const current = deps.session.state()
    if (reprinting || (current.kind === 'event' && current.phase.kind === 'printing')) {
      return { ok: false, reason: 'busy', detail: '' }
    }
    reprinting = true
    try {
      const open = deps.session.openEvent()
      const path = open ? montagePath(open.folder, fileName) : null
      if (!open || !path || !(await listMontages(open.folder)).includes(fileName)) return { ok: false, reason: 'missing', detail: '' }
      const result = await deps.printer.print(ticketFor(path, 1, open.mode))
      return result.ok ? { ok: true } : { ok: false, reason: result.reason, detail: result.detail }
    } catch (error) {
      return { ok: false, reason: 'failed', detail: error instanceof Error ? error.message : String(error) }
    } finally {
      reprinting = false
    }
  }
}

/** `gallery:*` (PRD §6.6, RF14): the open event's montages, by name only. */
export function registerGalleryHandlers(deps: { session: Session; printer: Printer }): void {
  const { session } = deps
  const reprint = createGalleryReprinter(deps)

  handleInvoke(IPC_CHANNELS.galleryList, async () => {
    const open = session.openEvent()
    return { fileNames: open ? await listMontages(open.folder) : [] }
  })

  handleInvoke(IPC_CHANNELS.galleryGet, async ({ fileName, size }) => {
    const open = session.openEvent()
    return { jpeg: open ? await readMontage(open.folder, fileName, size) : null }
  })

  handleInvoke(IPC_CHANNELS.galleryReprint, ({ fileName }) => reprint(fileName))
}

/** Tells both windows a new montage is in the event folder. */
export function broadcastGalleryChanged(): void {
  broadcast(IPC_CHANNELS.galleryChanged, {})
}
