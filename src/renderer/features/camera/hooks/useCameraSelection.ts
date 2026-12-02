import { useEffect, useState } from 'react'
import type { CameraSelectionState } from '@shared/ipc'

export type CameraSelectionView =
  | { status: 'loading' }
  | { status: 'ready'; value: CameraSelectionState }
  | { status: 'error' }

/** Available cameras, active device, and persisted preference, kept current by `camera:selection`. */
export function useCameraSelection(): CameraSelectionView {
  const [view, setView] = useState<CameraSelectionView>({ status: 'loading' })

  useEffect(() => {
    let active = true
    let pushed = false
    const unsubscribe = window.fotomagica.camera.onSelection((value) => {
      pushed = true
      if (active) setView({ status: 'ready', value })
    })
    window.fotomagica.camera
      .getSelection()
      .then((value) => active && !pushed && setView({ status: 'ready', value }))
      .catch(() => active && !pushed && setView({ status: 'error' }))
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return view
}
