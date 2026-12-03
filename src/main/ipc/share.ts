import type { WebContents } from 'electron'
import { IPC_CHANNELS, type ShareState } from '@shared/ipc'
import { saveShare } from '../persist'
import type { ShareService } from '../share'
import { readWindowsHotspot } from '../share/windowsHotspot'
import { broadcast, handleInvoke } from './handle'

/** `share:*` (DESIGN §17). Only the laptop saves the settings and reads the hotspot; the TV reads the state. */
export function registerShareHandlers({ share, userData, isGuestWindow }: { share: ShareService; userData: string; isGuestWindow: (contents: WebContents) => boolean }): void {
  handleInvoke(IPC_CHANNELS.shareGetSettings, () => share.settings())
  handleInvoke(IPC_CHANNELS.shareGetState, () => share.state())
  handleInvoke(IPC_CHANNELS.shareReadWindowsHotspot, (_input, event) => (isGuestWindow(event.sender) ? { status: 'unavailable', reason: 'failed' } : readWindowsHotspot()))
  handleInvoke(IPC_CHANNELS.shareSaveSettings, async (settings, event) => {
    if (isGuestWindow(event.sender)) return share.state()
    await saveShare(userData, settings)
    // The operator saved the Wi-Fi by hand (the `Usar Hotspot do Windows` fallback): the startup notice goes.
    share.setHotspotFailed(false)
    return share.apply(settings)
  })
}

export function broadcastShareState(state: ShareState): void {
  broadcast(IPC_CHANNELS.shareState, state)
}
