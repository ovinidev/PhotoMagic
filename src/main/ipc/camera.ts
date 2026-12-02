import type { WebContents } from 'electron'
import { IPC_CHANNELS, type CameraOption, type CameraSelectionState, type CameraStatus } from '@shared/ipc'
import { readConfig, saveCamera } from '../persist'
import type { GuestWindowController } from '../windows'
import { broadcast, handleInvoke, handleSend } from './handle'

/**
 * `camera:*`: the TV owns the `MediaStream` and reports its state and available video inputs;
 * main keeps the last report, persists the operator's chosen camera in `config.json`, and relays
 * updates to both windows (DESIGN §4, §5). Reports from any other window are ignored.
 */
export function registerCameraHandlers({
  userData,
  tv,
  isGuestWindow,
}: {
  userData: string
  tv: GuestWindowController
  isGuestWindow: (contents: WebContents) => boolean
}): void {
  let status: CameraStatus = { kind: 'idle' }
  let devices: CameraOption[] = []
  let activeDeviceId: string | null = null

  const updateStatus = (next: CameraStatus) => {
    status = next
    broadcast(IPC_CHANNELS.cameraStatus, status)
  }

  const currentSelection = async (): Promise<CameraSelectionState> => {
    const { camera } = await readConfig(userData)
    return { devices, activeDeviceId, preferred: camera }
  }
  const pushSelection = async () => broadcast(IPC_CHANNELS.cameraSelection, await currentSelection())

  handleInvoke(IPC_CHANNELS.cameraGetStatus, () => status)
  handleSend(IPC_CHANNELS.cameraReport, (report, event) => {
    if (!isGuestWindow(event.sender)) return
    updateStatus(report)
  })

  handleInvoke(IPC_CHANNELS.cameraGetSelection, currentSelection)
  handleInvoke(IPC_CHANNELS.cameraSelect, async ({ camera }) => {
    await saveCamera(userData, camera)
    const next = await currentSelection()
    broadcast(IPC_CHANNELS.cameraSelection, next)
    return next
  })
  handleSend(IPC_CHANNELS.cameraReportDevices, (report, event) => {
    if (!isGuestWindow(event.sender)) return
    devices = report.devices
    activeDeviceId = report.activeDeviceId
    void pushSelection().catch((error: unknown) => console.error('[camera] could not broadcast selection', error))
  })

  // No TV window, no camera: whatever the TV last said is stale.
  tv.onChange((state) => {
    if (state.tv.kind === 'closed') {
      if (status.kind !== 'idle') updateStatus({ kind: 'idle' })
      if (devices.length > 0 || activeDeviceId !== null) {
        devices = []
        activeDeviceId = null
        void pushSelection().catch(() => {})
      }
    }
  })
}
