import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc'
import { defaultShareSettings } from '@shared/share'
import type { ShareService } from '../share'
import { registerShareHandlers } from './share'

const handlers = vi.hoisted(() => new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>())
vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: { handle: (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => handlers.set(channel, handler), on: () => {} },
}))

const tv = {} as WebContents
const laptop = {} as WebContents
const invoke = (channel: string, sender: WebContents, payload?: unknown) => handlers.get(channel)!({ sender }, payload)

let share: ShareService
const syncHotspot = vi.fn(() => Promise.resolve())

beforeEach(() => {
  vi.clearAllMocks()
  share = { apply: vi.fn(), state: vi.fn(), settings: vi.fn() } as unknown as ShareService
  registerShareHandlers({ share, isGuestWindow: (contents) => contents === tv, syncHotspot })
})

describe('share:sync-hotspot', () => {
  it('runs the hotspot sync for the laptop', async () => {
    await invoke(IPC_CHANNELS.shareSyncHotspot, laptop).catch(() => {})
    expect(syncHotspot).toHaveBeenCalledTimes(1)
  })

  it('never lets the TV turn the hotspot on', async () => {
    await invoke(IPC_CHANNELS.shareSyncHotspot, tv).catch(() => {})
    expect(syncHotspot).not.toHaveBeenCalled()
  })
})

describe('share:save-settings', () => {
  it('refuses a WPA password shorter than 8 characters', async () => {
    const settings = { ...defaultShareSettings(), enabled: true, wifi: { ssid: 'evento', password: '123', security: 'WPA' as const, hidden: false } }
    await expect(invoke(IPC_CHANNELS.shareSaveSettings, laptop, settings)).rejects.toThrow('8 to 63')
    expect(share.apply).not.toHaveBeenCalled()
  })
})
