import type { WebContents } from 'electron'
import { IPC_CHANNELS, type ShareState } from '@shared/ipc'
import type { ShareService } from '../share'
import { broadcast, handleInvoke } from './handle'

/** `share:*` (DESIGN §17). Only the laptop uses the switch and syncs the hotspot; the TV reads the state. */
export function registerShareHandlers({
  share,
  isGuestWindow,
  syncHotspot,
  allowFirewall,
}: {
  share: ShareService
  isGuestWindow: (contents: WebContents) => boolean
  syncHotspot: () => Promise<unknown>
  allowFirewall: () => Promise<unknown>
}): void {
  handleInvoke(IPC_CHANNELS.shareGetState, () => share.state())
  // `Tentar de novo`: the same sync as at app start; it sets `hotspotFailed` itself.
  handleInvoke(IPC_CHANNELS.shareSyncHotspot, async (_input, event) => {
    if (!isGuestWindow(event.sender)) await syncHotspot()
    return share.state()
  })
  handleInvoke(IPC_CHANNELS.shareAllowFirewall, async (_input, event) => {
    if (!isGuestWindow(event.sender)) await allowFirewall()
    return share.state()
  })
  handleInvoke(IPC_CHANNELS.shareSetEnabled, (enabled, event) => (isGuestWindow(event.sender) ? share.state() : share.setEnabled(enabled)))
}

export function broadcastShareState(state: ShareState): void {
  broadcast(IPC_CHANNELS.shareState, state)
}
