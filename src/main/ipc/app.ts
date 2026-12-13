import { statfs } from 'node:fs/promises'
import { app } from 'electron'
import { IPC_CHANNELS, type DiskStorage } from '@shared/ipc'
import type { RuntimeFlags } from '@shared/runtime'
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
  session,
  statfsFn = statfs,
}: {
  flags: RuntimeFlags
  desktop: string
  session: Session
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
}
