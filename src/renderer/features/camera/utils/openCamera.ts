import { cameraConstraints, selectCamera, videoInputs, type CameraPreference } from '@shared/capture'
import type { CameraOption } from '@shared/ipc'

export type MediaDevicesLike = Pick<MediaDevices, 'enumerateDevices' | 'getUserMedia'>

export type OpenedCamera = {
  stream: MediaStream
  track: MediaStreamTrack
  deviceId: string
  label: string
  width: number
  height: number
  devices: CameraOption[]
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}

function toCameraOptions(devices: readonly MediaDeviceInfo[]): CameraOption[] {
  return videoInputs(devices)
    .filter((device) => device.deviceId.length > 0)
    .map((device) => ({
      deviceId: device.deviceId.slice(0, 256),
      label: device.label.slice(0, 256),
    }))
}

/** Lists connected video inputs with non-empty deviceIds, capped to IPC field lengths. */
export async function listCameraOptions(media: MediaDevicesLike): Promise<CameraOption[]> {
  return toCameraOptions(await media.enumerateDevices())
}

async function requestStream(media: MediaDevicesLike, deviceId: string | null): Promise<MediaStream> {
  try {
    return await media.getUserMedia(cameraConstraints(deviceId))
  } catch (error) {
    // The chosen device vanished between listing and opening: take whatever camera is there.
    const name = error instanceof DOMException ? error.name : ''
    if (deviceId && (name === 'OverconstrainedError' || name === 'NotFoundError')) {
      return media.getUserMedia(cameraConstraints(null))
    }
    throw error
  }
}

/**
 * Opens the camera as DESIGN §5 says: saved preference first, then `MX Brio`, then external webcams
 * over built-in/virtual cameras, else the first camera, asking for 1920×1080 at 30 fps as ideals.
 * Before camera permission exists, labels are empty; then the list is read again after opening
 * and a better match replaces the camera opened blind.
 * Rejects with the `getUserMedia` error, or a `NotFoundError` when there is no camera at all.
 */
export async function openCamera(media: MediaDevicesLike, preferred: CameraPreference | null = null): Promise<OpenedCamera> {
  let listed = await media.enumerateDevices()
  const cameras = videoInputs(listed)
  if (cameras.length === 0) throw new DOMException('No camera connected', 'NotFoundError')

  let chosen = selectCamera(listed, preferred)
  let stream = await requestStream(media, chosen?.deviceId || null)

  if (cameras.every((camera) => camera.label === '')) {
    listed = await media.enumerateDevices()
    const better = selectCamera(listed, preferred)
    const openedId = stream.getVideoTracks()[0]?.getSettings().deviceId
    if (better?.deviceId && better.deviceId !== openedId) {
      stopStream(stream)
      chosen = better
      stream = await requestStream(media, better.deviceId)
    }
  }

  const track = stream.getVideoTracks()[0]
  if (!track) {
    stopStream(stream)
    throw new DOMException('The camera delivered no video track', 'NotReadableError')
  }
  const settings = track.getSettings()
  return {
    stream,
    track,
    deviceId: settings.deviceId ?? chosen?.deviceId ?? '',
    label: track.label,
    width: settings.width ?? 0,
    height: settings.height ?? 0,
    devices: toCameraOptions(listed),
  }
}
