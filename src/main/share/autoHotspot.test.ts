import { describe, expect, it, vi } from 'vitest'
import { defaultShareSettings, type ShareSettings, type WindowsHotspot } from '@shared/share'
import { syncWindowsHotspot } from './autoHotspot'

const HOTSPOT: WindowsHotspot = { status: 'ok', ssid: 'NOTEBOOK 1234', password: 'senha-teste', active: true }

function run(hotspot: WindowsHotspot, current: ShareSettings = { ...defaultShareSettings(), enabled: true }) {
  const save = vi.fn(async () => undefined)
  return { save, result: syncWindowsHotspot({ read: async () => hotspot, settings: () => current, save }) }
}

describe('syncWindowsHotspot (DESIGN §17)', () => {
  it('saves the hotspot name and passphrase into the share Wi-Fi, keeping the other settings', async () => {
    const { save, result } = run(HOTSPOT)
    await expect(result).resolves.toBe('ok')
    expect(save).toHaveBeenCalledWith({ ...defaultShareSettings(), enabled: true, wifi: { ssid: 'NOTEBOOK 1234', password: 'senha-teste', security: 'WPA', hidden: false } })
  })

  it('does not rewrite settings that already match', async () => {
    const current = { ...defaultShareSettings(), wifi: { ssid: 'NOTEBOOK 1234', password: 'senha-teste', security: 'WPA' as const, hidden: false } }
    const { save, result } = run(HOTSPOT, current)
    await expect(result).resolves.toBe('ok')
    expect(save).not.toHaveBeenCalled()
  })

  it('still saves the name and passphrase but reports a hotspot that stayed off', async () => {
    const { save, result } = run({ ...HOTSPOT, active: false })
    await expect(result).resolves.toBe('failed')
    expect(save).toHaveBeenCalled()
  })

  it('keeps the saved settings when the hotspot cannot be read, and skips outside Windows', async () => {
    const failed = run({ status: 'unavailable', reason: 'failed' })
    await expect(failed.result).resolves.toBe('failed')
    expect(failed.save).not.toHaveBeenCalled()
    await expect(run({ status: 'unavailable', reason: 'not-windows' }).result).resolves.toBe('skipped')
  })

  it('never saves a passphrase no phone can join', async () => {
    const { save, result } = run({ ...HOTSPOT, password: 'curta' })
    await expect(result).resolves.toBe('failed')
    expect(save).not.toHaveBeenCalled()
  })
})
