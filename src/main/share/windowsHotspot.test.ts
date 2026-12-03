import { describe, expect, it, vi } from 'vitest'
import { parseHotspotOutput, readWindowsHotspot } from './windowsHotspot'

const OUTPUT = '{"ssid":"Festa 1234","password":"senha-de-teste","state":"On"}\r\n'

describe('readWindowsHotspot (DESIGN §17)', () => {
  it('reads the name, passphrase and state the script prints', async () => {
    await expect(readWindowsHotspot({ platform: 'win32', run: async () => OUTPUT })).resolves.toEqual({ status: 'ok', ssid: 'Festa 1234', password: 'senha-de-teste', active: true })
    expect(parseHotspotOutput(OUTPUT.replace('On', 'Off'))).toMatchObject({ status: 'ok', active: false })
  })

  it('says why when there is nothing to read', async () => {
    expect(parseHotspotOutput('{"noProfile":true}')).toEqual({ status: 'unavailable', reason: 'no-profile' })
    for (const bad of ['', 'garbage', '{"ssid":"","password":"x","state":"On"}', '{"ssid":"a"}']) {
      expect(parseHotspotOutput(bad), bad).toEqual({ status: 'unavailable', reason: 'failed' })
    }
  })

  it('turns the hotspot on only when asked, with a longer timeout', async () => {
    const run = vi.fn(async (_script: string, _timeout: number) => OUTPUT)
    await readWindowsHotspot({ platform: 'win32', run })
    await readWindowsHotspot({ platform: 'win32', start: true, run })
    expect(run.mock.calls.map(([script, timeout]) => [script.includes('$start = $true'), script.includes('StartTetheringAsync'), timeout])).toEqual([
      [false, true, 15_000],
      [true, true, 30_000],
    ])
  })

  it('never runs PowerShell outside Windows', async () => {
    const run = vi.fn(async () => OUTPUT)
    await expect(readWindowsHotspot({ platform: 'linux', run })).resolves.toEqual({ status: 'unavailable', reason: 'not-windows' })
    expect(run).not.toHaveBeenCalled()
  })

  it('turns a failed run into an answer and logs nothing', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    await expect(readWindowsHotspot({ platform: 'win32', run: () => Promise.reject(new Error('boom')) })).resolves.toEqual({ status: 'unavailable', reason: 'failed' })
    for (const log of logs) {
      expect(log).not.toHaveBeenCalled()
      log.mockRestore()
    }
  })
})
