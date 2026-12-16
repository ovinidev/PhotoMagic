import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultShareSettings, type ShareSettings } from '@shared/share'
import { createShareService } from './service'

const port = 20000 + Math.floor(Math.random() * 20000)
const settings = (patch: Partial<ShareSettings> = {}): ShareSettings => ({
  ...defaultShareSettings(),
  enabled: true,
  port,
  hostOverride: '127.0.0.1',
  wifi: { ssid: 'FotoMagica', password: 'festa;2026', security: 'WPA', hidden: false },
  ...patch,
})

describe('share service (DESIGN §17)', () => {
  it('stays off and binds nothing until the operator turns it on', async () => {
    const service = createShareService({ settings: defaultShareSettings(), interfaces: () => ({}), onChange: () => {} })
    expect(await service.start()).toMatchObject({ status: 'off', url: null, wifiQr: null })
  })

  it('reports no address when the laptop is on no private network', async () => {
    const service = createShareService({ settings: settings({ hostOverride: '' }), interfaces: () => ({}), onChange: () => {} })
    expect(await service.start()).toMatchObject({ status: 'error', error: 'no-address' })
  })

  it('links the round originals, hides them on a new round and revokes it when the event ends', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-share-'))
    await writeFile(join(dir, '21-45-08_1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    const states: string[] = []
    const service = createShareService({ settings: settings(), interfaces: () => ({}), onChange: (state) => states.push(state.status) })
    const started = await service.start()
    expect(started).toMatchObject({ status: 'running', host: '127.0.0.1', wifiQr: String.raw`WIFI:T:WPA;S:FotoMagica;P:festa\;2026;;` })

    service.publish({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: join(dir, '21-45-08_1.jpg') }] })
    const url = service.state().url
    expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${port}/p/[\\w-]{22}$`))
    expect((await fetch(`${url}/foto-1.jpg`)).status).toBe(200)

    service.endRound()
    expect(service.state().url).toBeNull()
    // Old round links stay valid across 600+ subsequent rounds while the event is open.
    for (let i = 0; i < 605; i++) {
      service.publish({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: join(dir, '21-45-08_1.jpg') }] })
    }
    expect((await fetch(`${url}/foto-1.jpg`)).status).toBe(200)

    service.endEvent()
    expect((await fetch(`${url}/foto-1.jpg`)).status).toBe(404)

    expect(await service.setEnabled(false)).toMatchObject({ status: 'off', host: null })
    await expect(fetch(`${url}`)).rejects.toThrow()
    expect(states.length).toBeGreaterThan(0)
  })

  it('binds only the hotspot address, never the home router, and follows the hotspot when it goes off and on', async () => {
    const router = { 'Wi-Fi': [{ address: '192.168.0.20', family: 'IPv4', internal: false }] }
    const withHotspot = { ...router, lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }
    let interfaces: Record<string, { address: string; family: string; internal: boolean }[]> = router
    const service = createShareService({ settings: settings({ hostOverride: '', port: port + 2 }), interfaces: () => interfaces, hotspotIp: '127.0.0.1', onChange: () => {} })
    expect(await service.start()).toMatchObject({ status: 'error', error: 'no-address', host: null })
    interfaces = withHotspot
    service.refreshNetwork()
    await expect.poll(() => service.state().status).toBe('running')
    expect(service.state().host).toBe('127.0.0.1')
    interfaces = router
    service.refreshNetwork()
    await expect.poll(() => service.state().status).toBe('error')
    expect(service.state()).toMatchObject({ error: 'no-address', host: null })
    await service.stop()
  })

  it('the switch always saves, even over an old WPA password no phone can join, and clears the hotspot notice', async () => {
    const writes: ShareSettings[] = []
    const old = settings({ enabled: false, hostOverride: '', wifi: { ssid: 'Festa', password: 'curta', security: 'WPA', hidden: false } })
    const service = createShareService({ settings: old, interfaces: () => ({}), onChange: () => {}, persist: async (next) => void writes.push(next) })
    service.setHotspotFailed(true)
    expect(await service.setEnabled(true)).toMatchObject({ status: 'error', hotspotFailed: false })
    expect(await service.setEnabled(false)).toMatchObject({ status: 'off' })
    expect(writes.map((next) => next.enabled)).toEqual([true, false])
    expect(service.toggles()).toBe(2)
  })

  it('retries a failed bind while the hotspot address is up, as Windows shows the address before it lets a server bind', async () => {
    const { createServer } = await import('node:http')
    const blocker = createServer()
    await new Promise<void>((resolve) => blocker.listen(port + 3, '127.0.0.1', resolve))
    const lo = { lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }] }
    const logs: string[] = []
    const service = createShareService({ settings: settings({ hostOverride: '', port: port + 3 }), interfaces: () => lo, hotspotIp: '127.0.0.1', onChange: () => {}, log: (message) => logs.push(message) })
    expect(await service.start()).toMatchObject({ status: 'error', host: '127.0.0.1' })
    service.refreshNetwork()
    await expect.poll(() => logs.length).toBe(1)
    await new Promise<void>((resolve) => blocker.close(() => resolve()))
    await expect
      .poll(() => {
        service.refreshNetwork()
        return service.state().status
      })
      .toBe('running')
    // The failure is logged once, however often the bind is retried.
    expect(logs).toHaveLength(1)
    await service.stop()
  })

  it('drops a hotspot sync result when the operator used the switch while it ran', async () => {
    const service = createShareService({ settings: settings({ enabled: false, hostOverride: '' }), interfaces: () => ({}), onChange: () => {} })
    const since = service.toggles()
    await service.setEnabled(true)
    await service.setEnabled(false)
    service.setHotspotFailed(true, since)
    expect(service.state()).toMatchObject({ status: 'off', hotspotFailed: false })
    service.setHotspotFailed(true, service.toggles())
    expect(service.state().hotspotFailed).toBe(true)
  })

  it('tracks firewallBlocked and emits only on changes', () => {
    const changes: boolean[] = []
    const service = createShareService({
      settings: settings({ enabled: false, hostOverride: '' }),
      interfaces: () => ({}),
      onChange: (state) => changes.push(state.firewallBlocked),
    })
    expect(service.state().firewallBlocked).toBe(false)
    service.setFirewallBlocked(true)
    service.setFirewallBlocked(true)
    service.setFirewallBlocked(false)
    expect(changes).toEqual([true, false])
    expect(service.state().firewallBlocked).toBe(false)
  })

  it('clears the TV QR link while off and restores previously issued guest links when turned back on', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-share-toggle-'))
    await writeFile(join(dir, '21-45-08_1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    const service = createShareService({ settings: settings(), interfaces: () => ({}), onChange: () => {} })
    await service.start()

    service.publish({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: join(dir, '21-45-08_1.jpg') }] })
    const originalUrl = service.state().url
    expect(originalUrl).toBeTruthy()
    expect((await fetch(`${originalUrl}/foto-1.jpg`)).status).toBe(200)

    const offState = await service.setEnabled(false)
    expect(offState).toMatchObject({ status: 'off', url: null, wifiQr: null })
    await expect(fetch(`${originalUrl}/foto-1.jpg`)).rejects.toThrow()

    const onState = await service.setEnabled(true)
    expect(onState).toMatchObject({ status: 'running', url: originalUrl })
    expect((await fetch(`${originalUrl}/foto-1.jpg`)).status).toBe(200)
    await service.stop()
  })
})
