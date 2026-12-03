import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc'
import { defaultShareSettings } from '@shared/share'
import type { ShareService } from '../share'
import { saveShare } from '../persist'
import { readWindowsHotspot } from '../share/windowsHotspot'
import { registerShareHandlers } from './share'

const handlers = vi.hoisted(() => new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>())
vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => handlers.set(channel, handler), on: () => {} },
}))
vi.mock('../persist', () => ({ saveShare: vi.fn() }))
vi.mock('../share/windowsHotspot', () => ({ readWindowsHotspot: vi.fn() }))

const tv = {} as WebContents
const laptop = {} as WebContents
const invoke = (channel: string, sender: WebContents, payload?: unknown) => handlers.get(channel)!({ sender }, payload)

beforeEach(() => {
  vi.clearAllMocks()
  const share = { apply: vi.fn(), state: vi.fn(), settings: vi.fn() } as unknown as ShareService
  registerShareHandlers({ share, userData: 'userData', isGuestWindow: (contents) => contents === tv })
})

describe('share:read-windows-hotspot', () => {
  const found = { status: 'ok', ssid: 'Festa', password: 'senha-de-teste', active: true } as const

  it('answers the laptop with what Windows has', async () => {
    vi.mocked(readWindowsHotspot).mockResolvedValue(found)
    await expect(invoke(IPC_CHANNELS.shareReadWindowsHotspot, laptop)).resolves.toEqual(found)
  })

  it('never hands the passphrase to the TV', async () => {
    await expect(invoke(IPC_CHANNELS.shareReadWindowsHotspot, tv)).resolves.toEqual({ status: 'unavailable', reason: 'failed' })
    expect(readWindowsHotspot).not.toHaveBeenCalled()
  })
})

describe('share:save-settings', () => {
  it('refuses a WPA password shorter than 8 characters', async () => {
    const settings = { ...defaultShareSettings(), enabled: true, wifi: { ssid: 'evento', password: '123', security: 'WPA' as const, hidden: false } }
    await expect(invoke(IPC_CHANNELS.shareSaveSettings, laptop, settings)).rejects.toThrow('8 to 63')
    expect(saveShare).not.toHaveBeenCalled()
  })
})
