import { IPC_CHANNELS, type GalleryReprintResult, type GalleryShare } from '@shared/ipc'
import { findMontagePhotos, listMontages, montagePath, readMontage } from '../gallery'
import { ticketFor, type Printer } from '../print'
import type { Session } from '../session'
import type { ShareService } from '../share'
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
      const result = await deps.printer.print(ticketFor(path, 1))
      return result.ok ? { ok: true } : { ok: false, reason: result.reason, detail: result.detail }
    } catch (error) {
      return { ok: false, reason: 'failed', detail: error instanceof Error ? error.message : String(error) }
    } finally {
      reprinting = false
    }
  }
}

/** Resolves the download QR link for one gallery montage, reusing the local share server. */
export function createGalleryShareResolver(
  deps: { session: Pick<Session, 'openEvent'>; share: Pick<ShareService, 'state' | 'urlFor'> },
): (fileName: string) => Promise<GalleryShare> {
  return async (fileName: string): Promise<GalleryShare> => {
    const shareState = deps.share.state()
    if (shareState.status === 'off') return { url: null, wifiQr: null, ssid: '', reason: 'server-off' }
    if (shareState.status === 'error') return { url: null, wifiQr: null, ssid: '', reason: 'server-error' }
    const open = deps.session.openEvent()
    if (!open) return { url: null, wifiQr: null, ssid: '', reason: 'no-photos' }
    const photos = await findMontagePhotos(open.folder, fileName)
    if (deps.session.openEvent() !== open || photos.length === 0) return { url: null, wifiQr: null, ssid: '', reason: 'no-photos' }
    const url = deps.share.urlFor({ fileName, photos })
    if (!url) return { url: null, wifiQr: null, ssid: '', reason: 'server-error' }
    return { url, wifiQr: shareState.wifiQr, ssid: shareState.ssid, reason: 'ok' }
  }
}

/** `gallery:*` (PRD §6.6, RF14): the open event's montages, by name only. */
export function registerGalleryHandlers(deps: { session: Session; printer: Printer; share: ShareService }): void {
  const { session } = deps
  const reprint = createGalleryReprinter(deps)
  const getShare = createGalleryShareResolver(deps)

  handleInvoke(IPC_CHANNELS.galleryList, async () => {
    const open = session.openEvent()
    return { fileNames: open ? await listMontages(open.folder) : [] }
  })

  handleInvoke(IPC_CHANNELS.galleryGet, async ({ fileName, size }) => {
    const open = session.openEvent()
    return { jpeg: open ? await readMontage(open.folder, fileName, size) : null }
  })

  handleInvoke(IPC_CHANNELS.galleryReprint, ({ fileName }) => reprint(fileName))
  handleInvoke(IPC_CHANNELS.galleryGetShare, ({ fileName }) => getShare(fileName))
}

/** Tells both windows a new montage is in the event folder. */
export function broadcastGalleryChanged(): void {
  broadcast(IPC_CHANNELS.galleryChanged, {})
}
