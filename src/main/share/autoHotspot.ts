import { hasInvalidWpaPassword, type ShareSettings, type WindowsHotspot } from '@shared/share'

export type HotspotSyncDeps = {
  /** The Windows Mobile Hotspot after turning it on when it was off (`readWindowsHotspot({ start: true })`). */
  read: () => Promise<WindowsHotspot>
  /** How many times the operator used the share switch so far (`ShareService.toggles`). */
  toggles: () => number
  /** Saves the Wi-Fi and turns the share on unless the operator used the switch since `since`, then restarts the server (`ShareService.syncWifi`). */
  syncWifi: (wifi: ShareSettings['wifi'], since: number) => Promise<unknown>
  /** True once the laptop has the hotspot's address (`192.168.137.1`). */
  hotspotUp: () => boolean
  sleep?: (ms: number) => Promise<void>
  /** How long to wait for the hotspot's address after turning it on. */
  addressTimeoutMs?: number
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * On every app start (DESIGN §17): the operator is a layperson, so the share Wi-Fi follows the Windows
 * Mobile Hotspot by itself. The hotspot is turned on if it was off; once it is on and the laptop has
 * its address, its name and passphrase are saved into the share settings with the share turned on
 * (unless the operator used the switch meanwhile: the last choice wins) and the server restarts on that
 * address, also when nothing changed. `failed` when the hotspot could not be read, stayed off or never
 * got its address: the saved settings stay untouched and the operator sees a notice. `skipped`
 * outside Windows. Nothing here is logged: the answer holds the passphrase.
 */
export async function syncWindowsHotspot({ read, toggles, syncWifi, hotspotUp, sleep = pause, addressTimeoutMs = 20_000 }: HotspotSyncDeps): Promise<'ok' | 'failed' | 'skipped'> {
  const since = toggles()
  const hotspot = await read()
  if (hotspot.status !== 'ok') return hotspot.reason === 'not-windows' ? 'skipped' : 'failed'
  const wifi: ShareSettings['wifi'] = { ssid: hotspot.ssid, password: hotspot.password, security: 'WPA', hidden: false }
  if (hasInvalidWpaPassword({ enabled: true, port: 0, hostOverride: '', wifi })) return 'failed'
  let up = hotspotUp()
  for (let waited = 0; hotspot.active && !up && waited < addressTimeoutMs; waited += 500) {
    await sleep(500)
    up = hotspotUp()
  }
  if (!hotspot.active || !up) return 'failed'
  await syncWifi(wifi, since)
  return 'ok'
}
