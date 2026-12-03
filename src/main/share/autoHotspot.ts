import { hasInvalidWpaPassword, type ShareSettings, type WindowsHotspot } from '@shared/share'

export type HotspotSyncDeps = {
  /** The Windows Mobile Hotspot after turning it on when it was off (`readWindowsHotspot({ start: true })`). */
  read: () => Promise<WindowsHotspot>
  settings: () => ShareSettings
  /** Writes `config.json` and restarts the share server with the new settings. */
  save: (next: ShareSettings) => Promise<unknown>
}

/**
 * On app start (DESIGN §17): the operator is a layperson, so the share Wi-Fi follows the Windows
 * Mobile Hotspot by itself. Its name and passphrase are saved into the share settings when they
 * differ, so the TV's Wi-Fi QR always joins it, and the hotspot is turned on if it was off.
 * `failed` when the hotspot could not be read or is still off: the saved settings stay and the
 * operator sees a notice. `skipped` outside Windows. Nothing here is logged: the answer holds the passphrase.
 */
export async function syncWindowsHotspot({ read, settings, save }: HotspotSyncDeps): Promise<'ok' | 'failed' | 'skipped'> {
  const hotspot = await read()
  if (hotspot.status !== 'ok') return hotspot.reason === 'not-windows' ? 'skipped' : 'failed'
  const current = settings()
  const next: ShareSettings = { ...current, wifi: { ssid: hotspot.ssid, password: hotspot.password, security: 'WPA', hidden: false } }
  if (hasInvalidWpaPassword(next)) return 'failed'
  const same = current.wifi.ssid === next.wifi.ssid && current.wifi.password === next.wifi.password && current.wifi.security === 'WPA' && !current.wifi.hidden
  if (!same) await save(next)
  return hotspot.active ? 'ok' : 'failed'
}
