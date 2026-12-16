/**
 * Camera device choice (DESIGN §5). Pure, over the fields of `MediaDeviceInfo` it needs.
 */

/** The MX Brio is matched by this text in the device label, case-insensitively. */
export const PREFERRED_CAMERA_LABEL = 'MX Brio'

/** Built-in laptop and virtual cameras are deprioritized behind external webcams when no preference is saved. */
const DEPRIORITIZED_CAMERA_RE = /\b(integrated|built-in|internal|user facing|facetime|ir camera|virtual)\b/i

export type CameraDevice = {
  deviceId: string
  kind: string
  label: string
}

export type CameraPreference = {
  deviceId: string
  label: string
}

/** Video inputs only, in the order the system reports them. */
export function videoInputs<D extends CameraDevice>(devices: readonly D[]): D[] {
  return devices.filter((device) => device.kind === 'videoinput')
}

/** True when a label identifies a built-in laptop camera or virtual camera rather than an external webcam. */
export function isDeprioritizedCameraLabel(label: string): boolean {
  return DEPRIORITIZED_CAMERA_RE.test(label)
}

/**
 * Picks the camera to open:
 * 1. Saved preference (matching by `deviceId`, then by normalized `label` if the USB port changed).
 * 2. Device whose label contains `MX Brio`.
 * 3. First external camera (non-empty label that is not a built-in laptop or virtual camera).
 * 4. First video input (also covers empty labels before permission is granted), or `null` without any.
 */
export function selectCamera<D extends CameraDevice>(devices: readonly D[], preferred: CameraPreference | null = null): D | null {
  const cameras = videoInputs(devices)
  if (cameras.length === 0) return null

  if (preferred) {
    if (preferred.deviceId) {
      const byId = cameras.find((camera) => camera.deviceId === preferred.deviceId)
      if (byId) return byId
    }
    const preferredLabel = preferred.label.trim().toLowerCase()
    if (preferredLabel) {
      const byLabel = cameras.find((camera) => camera.label.trim().toLowerCase() === preferredLabel)
      if (byLabel) return byLabel
    }
  }

  const needle = PREFERRED_CAMERA_LABEL.toLowerCase()
  const brio = cameras.find((camera) => camera.label.toLowerCase().includes(needle))
  if (brio) return brio

  const external = cameras.find((camera) => camera.label.trim() !== '' && !isDeprioritizedCameraLabel(camera.label))
  if (external) return external

  return cameras[0] ?? null
}

/** `getUserMedia` constraints: ideal 3840×2160 (4K) at 30 fps, no audio. Ideals only: lower-res cameras fall back to their closest mode. */
export function cameraConstraints(deviceId: string | null): MediaStreamConstraintsLike {
  return {
    audio: false,
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: 3840 },
      height: { ideal: 2160 },
      frameRate: { ideal: 30 },
    },
  }
}

/** Structural subset of DOM `MediaStreamConstraints`, so this file needs no DOM lib. */
export type MediaStreamConstraintsLike = {
  audio: false
  video: {
    deviceId?: { exact: string }
    width: { ideal: number }
    height: { ideal: number }
    frameRate: { ideal: number }
  }
}
