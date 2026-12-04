import { describe, expect, it } from 'vitest'
import { WINDOWS_HOTSPOT_IP, defaultShareSettings, type InterfaceAddress, type ShareSettings, type WindowsHotspot } from '@shared/share'
import { syncWindowsHotspot } from './autoHotspot'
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
      settings: share.settings,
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
  it('first boot: saves the hotspot Wi-Fi, keeping the other settings, and moves the server to the hotspot address', async () => {
    const { share, writes, sync } = setup(enabled(), { delay: 3 })
    await share.start()
    expect(share.state().host).toBe('192.168.0.20')
    await expect(sync()).resolves.toBe('ok')
    expect(writes).toEqual([{ ...enabled(), wifi: HOTSPOT_WIFI }])
    expect(share.state()).toMatchObject({ host: WINDOWS_HOTSPOT_IP, ssid: 'NOTEBOOK 1234' })
  })

  it('later boot: nothing to save, yet the server moves from the router to the hotspot address', async () => {
    const { share, writes, sync } = setup(enabled(HOTSPOT_WIFI), { delay: 2 })
    await share.start()
    expect(share.state().host).toBe('192.168.0.20')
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

  it('merges an operator save made while the hotspot was read: the fields the operator changed win, the sync applies the rest', async () => {
    const home = { ...defaultShareSettings(), enabled: true, port: 0, wifi: { ssid: 'Casa', password: 'senha-de-casa', security: 'WPA' as const, hidden: false } }
    const run = async (mine: ShareSettings) => {
      const { share, writes } = setup(home)
      let release!: (hotspot: WindowsHotspot) => void
      const running = syncWindowsHotspot({ read: () => new Promise((resolve) => (release = resolve)), settings: share.settings, syncWifi: share.syncWifi, hotspotUp: () => true })
      await share.apply(mine)
      release(HOTSPOT)
      await running
      return { final: share.settings(), writes }
    }
    // Only the port: the sync still saves the hotspot Wi-Fi.
    const port = await run({ ...home, port: 9000 })
    expect(port.final).toEqual({ ...home, port: 9000, wifi: HOTSPOT_WIFI })
    // The password and the share switch turned off: the operator's values stay, the hotspot name still comes in.
    const mine = await run({ ...home, enabled: false, wifi: { ...home.wifi, password: 'minha-senha' } })
    expect(mine.final).toEqual({ ...home, enabled: false, wifi: { ...HOTSPOT_WIFI, password: 'minha-senha' } })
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
