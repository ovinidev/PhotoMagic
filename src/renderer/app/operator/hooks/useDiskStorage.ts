import { useEffect, useState } from 'react'
import { DISK_REFRESH_MS } from '@shared/diskStorage'
import type { DiskStorage } from '@shared/ipc'

/**
 * Reads free disk storage on the photo drive for the operator window.
 * Refreshes every 60s, after each saved montage/print (`gallery.onChanged`), and whenever `refreshKey` changes.
 * Returns `null` if the read fails so the UI hides it quietly without affecting any round.
 */
export function useDiskStorage(refreshKey: string): DiskStorage {
  const [storage, setStorage] = useState<DiskStorage>(null)

  useEffect(() => {
    let cancelled = false

    const refresh = () => {
      window.fotomagica.app
        .getDiskStorage()
        .then((next) => {
          if (!cancelled) setStorage(next)
        })
        .catch(() => {
          if (!cancelled) setStorage(null)
        })
    }

    refresh()
    const timer = window.setInterval(refresh, DISK_REFRESH_MS)
    const unsubGallery = window.fotomagica.gallery.onChanged(refresh)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      unsubGallery()
    }
  }, [refreshKey])

  return storage
}
