import { describe, expect, it } from 'vitest'
import { WINDOWS_HOTSPOT_IP, defaultShareSettings, type InterfaceAddress, type ShareSettings, type WindowsHotspot } from '@shared/share'
import { createHotspotWatch, syncWindowsHotspot } from './autoHotspot'
import { createShareService } from './service'

const HOTSPOT: WindowsHotspot = { status: 'ok', ssid: 'NOTEBOOK 1234', password: 'senha-teste', active: true }
const HOTSPOT_WIFI = { ssid: 'NOTEBOOK 1234', password: 'senha-teste', security: 'WPA' as const, hidden: false }
type Interfaces = Record<string, InterfaceAddress[]>
const ROUTER: Interfaces = { 'Wi-Fi': [{ address: '192.168.0.20', family: 'IPv4', internal: false }] }
const hotspotOn = (base: Interfaces): Interfaces => ({ ...base, 'Conexão Local* 2': [{ address: WINDOWS_HOTSPOT_IP, family: 'IPv4', internal: false }] })

/**
 * A real share service over fake interfaces (the addresses are not this machine's, so the listen
 * fails and only the chosen `host` is checked). The hotspot address shows up after `delay` sleeps,
 * as it does a moment after Windows turns the hotspot on. `persist` records what is written.
 */
function setup(saved: ShareSettings, { before = ROUTER, delay = 0 }: { before?: Interfaces; delay?: number } = {}) {
  let sleeps = 0
  let interfaces = delay === 0 ? hotspotOn(before) : before
  const writes: ShareSettings[] = []
  const share = createShareService({ settings: saved, interfaces: () => interfaces, onChange: () => {}, persist: async (next) => void writes.push(next) })
  const sync = (hotspot: WindowsHotspot = HOTSPOT) =>
    syncWindowsHotspot({
      read: async () => hotspot,
      toggles: share.toggles,
      syncWifi: share.syncWifi,
      hotspotUp: () => Object.values(interfaces).flat().some((entry) => entry.address === WINDOWS_HOTSPOT_IP),
      sleep: async () => {
        sleeps += 1
        if (sleeps >= delay) interfaces = hotspotOn(before)
      },
    })
  return { share, writes, sync }
}

const enabled = (wifi = defaultShareSettings().wifi): ShareSettings => ({ ...defaultShareSettings(), enabled: true, port: 0, wifi })

describe('syncWindowsHotspot (DESIGN §17)', () => {
  it('first boot: never binds the home router, then saves the hotspot Wi-Fi, keeping the port, and binds the hotspot address', async () => {
    const { share, writes, sync } = setup(enabled(), { delay: 3 })
    expect(await share.start()).toMatchObject({ host: null, error: 'no-address' })
    await expect(sync()).resolves.toBe('ok')
    expect(writes).toEqual([{ ...enabled(), wifi: HOTSPOT_WIFI }])
    expect(share.state()).toMatchObject({ host: WINDOWS_HOTSPOT_IP, ssid: 'NOTEBOOK 1234' })
  })

  it('later boot: nothing to save, and the server binds the hotspot address once it is up', async () => {
    const { share, writes, sync } = setup(enabled(HOTSPOT_WIFI), { delay: 2 })
    expect((await share.start()).host).toBeNull()
    await expect(sync()).resolves.toBe('ok')
    expect(writes).toEqual([])
    expect(share.state().host).toBe(WINDOWS_HOTSPOT_IP)
  })

  it('turns the share on and replaces a saved home-router Wi-Fi', async () => {
    const home = { ...defaultShareSettings(), port: 0, wifi: { ssid: 'Casa', password: 'senha-de-casa', security: 'WPA' as const, hidden: true } }
    const { writes, sync } = setup(home)
    await expect(sync()).resolves.toBe('ok')
    expect(writes).toEqual([{ ...home, enabled: true, wifi: HOTSPOT_WIFI }])
    // Already on and matching: a later boot writes nothing.
    const again = setup({ ...home, enabled: true, wifi: HOTSPOT_WIFI })
    await again.sync()
    expect(again.writes).toEqual([])
  })

  it('later boot with no router: from no-address to the hotspot address once it is up', async () => {
    const { share, sync } = setup(enabled(HOTSPOT_WIFI), { before: {}, delay: 2 })
    expect((await share.start()).error).toBe('no-address')
    await expect(sync()).resolves.toBe('ok')
    expect(share.state()).toMatchObject({ host: WINDOWS_HOTSPOT_IP })
    expect(share.state().error).not.toBe('no-address')
  })

  it('the operator switch used while the hotspot was read wins: on then off ends off', async () => {
    const home = { ...defaultShareSettings(), port: 0, wifi: HOTSPOT_WIFI }
    const { share } = setup(home)
    let release!: (hotspot: WindowsHotspot) => void
    const running = syncWindowsHotspot({ read: () => new Promise((resolve) => (release = resolve)), toggles: share.toggles, syncWifi: share.syncWifi, hotspotUp: () => true })
    await share.setEnabled(true)
    await share.setEnabled(false)
    release(HOTSPOT)
    await expect(running).resolves.toBe('ok')
    expect(share.settings().enabled).toBe(false)
    expect(share.state().status).toBe('off')
  })

  it('clears a stale hostOverride once the hotspot works, so it can never block the sync', async () => {
    const { share, writes, sync } = setup({ ...enabled(HOTSPOT_WIFI), hostOverride: '10.9.9.9' })
    await expect(sync()).resolves.toBe('ok')
    expect(writes).toEqual([enabled(HOTSPOT_WIFI)])
    expect(share.state().host).toBe(WINDOWS_HOTSPOT_IP)
  })

  it('leaves the saved settings untouched when the hotspot stayed off or never got its address', async () => {
    const home = { ...defaultShareSettings(), port: 0, wifi: { ssid: 'Casa', password: 'senha-de-casa', security: 'WPA' as const, hidden: false } }
    const off = setup(home, { delay: 999 })
    await expect(off.sync({ ...HOTSPOT, active: false })).resolves.toBe('failed')
    const noAddress = setup(home, { delay: 999 })
    await expect(noAddress.sync()).resolves.toBe('failed')
    for (const { share, writes } of [off, noAddress]) {
      expect(writes).toEqual([])
      expect(share.settings()).toEqual(home)
    }
  })

  it('keeps the saved settings when the hotspot cannot be read or has a passphrase no phone can join, and skips outside Windows', async () => {
    for (const hotspot of [{ status: 'unavailable', reason: 'failed' } as const, { ...HOTSPOT, password: 'curta' }]) {
      const { writes, sync } = setup(enabled())
      await expect(sync(hotspot)).resolves.toBe('failed')
      expect(writes).toEqual([])
    }
    await expect(setup(enabled()).sync({ status: 'unavailable', reason: 'not-windows' })).resolves.toBe('skipped')
  })
})

describe('createHotspotWatch', () => {
  const on = { enabled: true, hostOverride: '' }

  it('turns a dropped hotspot back on at once, then every minute until it is back', () => {
    const dropped = createHotspotWatch({ retryMs: 60_000 })
    expect(dropped({ up: true, settings: on, now: 0 })).toBe(false)
    expect(dropped({ up: false, settings: on, now: 3_000 })).toBe(true)
    expect(dropped({ up: false, settings: on, now: 6_000 })).toBe(false)
    expect(dropped({ up: false, settings: on, now: 63_000 })).toBe(true)
    expect(dropped({ up: true, settings: on, now: 66_000 })).toBe(false)
    expect(dropped({ up: false, settings: on, now: 69_000 })).toBe(true)
  })

  it('leaves alone a hotspot that never came up, sharing switched off, and a manual address', () => {
    expect(createHotspotWatch()({ up: false, settings: on, now: 0 })).toBe(false)
    for (const settings of [{ ...on, enabled: false }, { ...on, hostOverride: '192.168.0.105' }]) {
      const dropped = createHotspotWatch()
      dropped({ up: true, settings, now: 0 })
      expect(dropped({ up: false, settings, now: 3_000 })).toBe(false)
    }
  })
})
