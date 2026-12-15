import { mkdir, statfs, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, type WebContents } from 'electron'
import { IPC_CHANNELS, type DiskStorage } from '@shared/ipc'
import type { RuntimeFlags } from '@shared/runtime'
import { buildDiagnosticLogBundle, logsDir } from '../persist/log'
import type { Session } from '../session'
import { handleInvoke } from './handle'

export type StatfsFn = typeof statfs

/** Reads free and total bytes for `targetPath`, returning `null` quietly on any error. */
export async function readDiskStorage(targetPath: string, statfsFn: StatfsFn = statfs): Promise<DiskStorage> {
  try {
    const stats = await statfsFn(targetPath)
    const freeBytes = stats.bavail * stats.bsize
    const totalBytes = stats.blocks * stats.bsize
    if (!Number.isFinite(freeBytes) || !Number.isFinite(totalBytes) || freeBytes < 0 || totalBytes <= 0) {
      return null
    }
    return { freeBytes, totalBytes }
  } catch {
    return null
  }
}

export function registerAppHandlers({
  flags,
  desktop,
  userData,
  session,
  isGuestWindow,
  statfsFn = statfs,
}: {
  flags: RuntimeFlags
  desktop: string
  userData: string
  session: Session
  isGuestWindow: (contents: WebContents) => boolean
  statfsFn?: StatfsFn
}): void {
  handleInvoke(IPC_CHANNELS.appGetVersion, () => ({
    version: app.getVersion(),
    e2e: flags.e2e,
  }))

  handleInvoke(IPC_CHANNELS.appGetDiskStorage, async () => {
    const open = session.openEvent()
    if (open) {
      const eventDisk = await readDiskStorage(open.folder, statfsFn)
      if (eventDisk !== null) return eventDisk
    }
    return readDiskStorage(desktop, statfsFn)
  })

  handleInvoke(IPC_CHANNELS.appDownloadLogs, async (_, event) => {
    if (isGuestWindow(event.sender)) return { status: 'error' as const }
    try {
      const now = new Date()
      const bundle = await buildDiagnosticLogBundle(userData, { version: app.getVersion(), now })
      if (flags.e2e) {
        const folder = logsDir(userData)
        await mkdir(folder, { recursive: true })
        const outPath = join(folder, 'fotomagica-logs.txt')
        await writeFile(outPath, bundle, 'utf8')
        return { status: 'saved' as const, path: outPath }
      }
      const fileName = `fotomagica-logs-${now.toISOString().slice(0, 10)}.txt`
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options: Electron.SaveDialogOptions = {
        title: 'Salvar logs de diagnóstico',
        defaultPath: join(app.getPath('downloads'), fileName),
        filters: [{ name: 'Arquivo de texto', extensions: ['txt', 'log'] }],
      }
      const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return { status: 'cancelled' as const }
      await writeFile(result.filePath, bundle, 'utf8')
      return { status: 'saved' as const, path: result.filePath }
    } catch {
      return { status: 'error' as const }
    }
  })
}
