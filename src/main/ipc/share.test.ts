import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '@shared/ipc'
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
const allowFirewall = vi.fn(() => Promise.resolve())

beforeEach(() => {
  vi.clearAllMocks()
  share = { setEnabled: vi.fn(), state: vi.fn() } as unknown as ShareService
  registerShareHandlers({ share, isGuestWindow: (contents) => contents === tv, syncHotspot, allowFirewall })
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

describe('share:set-enabled', () => {
  it('saves the switch from the laptop, whatever password is stored', async () => {
    await invoke(IPC_CHANNELS.shareSetEnabled, laptop, true).catch(() => {})
    expect(share.setEnabled).toHaveBeenCalledWith(true)
  })

  it('ignores the TV', async () => {
    await invoke(IPC_CHANNELS.shareSetEnabled, tv, true).catch(() => {})
    expect(share.setEnabled).not.toHaveBeenCalled()
  })
})

describe('share:allow-firewall', () => {
  it('runs the firewall allow action for the laptop', async () => {
    await invoke(IPC_CHANNELS.shareAllowFirewall, laptop).catch(() => {})
    expect(allowFirewall).toHaveBeenCalledTimes(1)
  })

  it('never lets the TV trigger firewall elevation', async () => {
    await invoke(IPC_CHANNELS.shareAllowFirewall, tv).catch(() => {})
    expect(allowFirewall).not.toHaveBeenCalled()
  })
})
