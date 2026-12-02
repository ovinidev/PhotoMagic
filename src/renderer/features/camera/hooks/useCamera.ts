import { useCallback, useEffect, useRef, useState } from 'react'
import type { CameraPreference } from '@shared/capture'
import type { CameraErrorReason, CameraStatus } from '@shared/ipc'
import { classifyCameraError } from '../utils/cameraErrors'
import { listCameraOptions, openCamera, type MediaDevicesLike } from '../utils/openCamera'

export type CameraState =
  | { kind: 'starting' }
  | { kind: 'live'; stream: MediaStream; deviceId: string; label: string; width: number; height: number }
  | { kind: 'error'; reason: CameraErrorReason }

export function toCameraStatus(state: CameraState, busy = false): CameraStatus {
  if (state.kind === 'live') {
    return { kind: 'live', label: state.label.slice(0, 256), width: state.width, height: state.height, ...(busy ? { busy: true } : {}) }
  }
  return state
}

function preferenceKey(preferred: CameraPreference | null): string {
  return preferred ? `${preferred.deviceId}\0${preferred.label}` : ''
}

/**
 * The TV's camera (DESIGN §4: the TV is the sole owner of the `MediaStream`). Opens using the
 * persisted camera preference (or smart default), switches live when the operator picks another
 * camera, reports every state and device list change to main, turns an unplugged camera into
 * `disconnected`, and reopens on its own when a device is plugged in while in error.
 */
export function useCamera(
  media: MediaDevicesLike & EventTarget = navigator.mediaDevices,
  busy = false,
): {
  state: CameraState
  retry: () => void
} {
  const [state, setState] = useState<CameraState>({ kind: 'starting' })
  const [attempt, setAttempt] = useState(0)
  const [preferredState, setPreferredState] = useState<{ ready: boolean; key: string }>({ ready: false, key: '' })
  const preferredRef = useRef<CameraPreference | null>(null)
  const preferredMetaRef = useRef<{ ready: boolean; key: string }>({ ready: false, key: '' })

  const retry = useCallback(() => {
    setState({ kind: 'starting' })
    setAttempt((value) => value + 1)
  }, [])

  useEffect(() => {
    let active = true
    let pushed = false
    const apply = (preferred: CameraPreference | null) => {
      if (!active) return
      const key = preferenceKey(preferred)
      if (preferredMetaRef.current.ready && preferredMetaRef.current.key === key) return
      if (preferredMetaRef.current.ready) setState({ kind: 'starting' })
      preferredMetaRef.current = { ready: true, key }
      preferredRef.current = preferred
      setPreferredState({ ready: true, key })
    }
    const unsubscribe = window.fotomagica.camera.onSelection((selection) => {
      pushed = true
      apply(selection.preferred)
    })
    window.fotomagica.camera
      .getSelection()
      .then((selection) => {
        if (!pushed) apply(selection.preferred)
      })
      .catch(() => {
        if (!pushed) apply(null)
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!preferredState.ready) return
    let active = true
    let opened: MediaStream | null = null
    const onEnded = () => active && setState({ kind: 'error', reason: 'disconnected' })

    openCamera(media, preferredRef.current)
      .then((camera) => {
        opened = camera.stream
        if (!active) {
          for (const track of camera.stream.getTracks()) track.stop()
          return
        }
        camera.track.addEventListener('ended', onEnded)
        setState({ kind: 'live', stream: camera.stream, deviceId: camera.deviceId, label: camera.label, width: camera.width, height: camera.height })
        window.fotomagica.camera.reportDevices({ devices: camera.devices, activeDeviceId: camera.deviceId || null })
      })
      .catch((error: unknown) => {
        if (!active) return
        setState({ kind: 'error', reason: classifyCameraError(error) })
        void listCameraOptions(media)
          .then((devices) => active && window.fotomagica.camera.reportDevices({ devices, activeDeviceId: null }))
          .catch(() => active && window.fotomagica.camera.reportDevices({ devices: [], activeDeviceId: null }))
      })

    return () => {
      active = false
      if (opened) {
        for (const track of opened.getTracks()) {
          track.removeEventListener('ended', onEnded)
          track.stop()
        }
      }
    }
  }, [media, attempt, preferredState.ready, preferredState.key])

  // While in error: a device plugged in reopens automatically. While live: refresh the device list for the selector.
  const inError = state.kind === 'error'
  const liveDeviceId = state.kind === 'live' ? state.deviceId : null
  useEffect(() => {
    let active = true
    const onDeviceChange = () => {
      if (inError) {
        retry()
        return
      }
      if (liveDeviceId !== null) {
        void listCameraOptions(media)
          .then((devices) => {
            if (active) window.fotomagica.camera.reportDevices({ devices, activeDeviceId: liveDeviceId || null })
          })
          .catch(() => {})
      }
    }
    media.addEventListener('devicechange', onDeviceChange)
    return () => {
      active = false
      media.removeEventListener('devicechange', onDeviceChange)
    }
  }, [media, retry, inError, liveDeviceId])

  useEffect(() => {
    window.fotomagica.camera.report(toCameraStatus(state, busy))
  }, [state, busy])

  return { state, retry }
}
