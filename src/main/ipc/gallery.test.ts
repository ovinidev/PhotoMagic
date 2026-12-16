import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState } from '@shared/ipc'
import type { PrintResult, Printer } from '../print'
import type { OpenEvent } from '../session'
import { createGalleryReprinter, createGalleryShareResolver } from './gallery'

const FILE_NAME = '21-45-08.jpg'

function makeOpenEvent(folder: string): OpenEvent {
  return {
    name: 'Festa',
    folder,
    slots: [],
    template: null,
    boxes: null,
  }
}

function makeEventState(phaseKind: 'capturing' | 'printing' = 'capturing'): SessionState {
  return {
    kind: 'event',
    name: 'Festa',
    timer: 0,
    copies: 1,
    taken: 0,
    previewRevision: 0,
    slots: [],
    boxes: null,
    framings: {},
    phase: phaseKind === 'printing' ? { kind: 'printing', step: 'sending' } : { kind: 'capturing' },
  }
}

let folder: string

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'photomagic-gallery-ipc-'))
  writeFileSync(join(folder, FILE_NAME), Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
})

afterEach(() => {
  rmSync(folder, { recursive: true, force: true })
})

describe('createGalleryReprinter', () => {
  it('sends only one print job when invoked concurrently and allows another once finished', async () => {
    let finishPrint!: (result: PrintResult) => void
    const print = vi.fn(
      () =>
        new Promise<PrintResult>((resolve) => {
          finishPrint = resolve
        }),
    )
    const printer: Pick<Printer, 'print'> = { print }
    const reprint = createGalleryReprinter({
      session: { openEvent: () => makeOpenEvent(folder), state: () => makeEventState('capturing') },
      printer,
    })

    const first = reprint(FILE_NAME)
    const second = reprint(FILE_NAME)

    await expect(second).resolves.toEqual({ ok: false, reason: 'busy', detail: '' })
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1))

    finishPrint({ ok: true })
    await expect(first).resolves.toEqual({ ok: true })

    // Once the first job settles, a new reprint is accepted.
    print.mockResolvedValueOnce({ ok: true })
    await expect(reprint(FILE_NAME)).resolves.toEqual({ ok: true })
    expect(print).toHaveBeenCalledTimes(2)
  })

  it('rejects with busy while a round print is already in progress', async () => {
    const print = vi.fn<Printer['print']>(() => Promise.resolve({ ok: true }))
    const reprint = createGalleryReprinter({
      session: { openEvent: () => makeOpenEvent(folder), state: () => makeEventState('printing') },
      printer: { print },
    })

    await expect(reprint(FILE_NAME)).resolves.toEqual({ ok: false, reason: 'busy', detail: '' })
    expect(print).not.toHaveBeenCalled()
  })

  it('clears the in-flight guard even when printer.print rejects', async () => {
    const print = vi
      .fn<Printer['print']>()
      .mockRejectedValueOnce(new Error('spooler crashed'))
      .mockResolvedValueOnce({ ok: true })
    const reprint = createGalleryReprinter({
      session: { openEvent: () => makeOpenEvent(folder), state: () => makeEventState('capturing') },
      printer: { print },
    })

    await expect(reprint(FILE_NAME)).resolves.toEqual({ ok: false, reason: 'failed', detail: 'spooler crashed' })
    await expect(reprint(FILE_NAME)).resolves.toEqual({ ok: true })
    expect(print).toHaveBeenCalledTimes(2)
  })
})

describe('createGalleryShareResolver', () => {
  it('returns the download link when the share server is running and photos exist on disk', async () => {
    mkdirSync(join(folder, 'Originais'), { recursive: true })
    mkdirSync(join(folder, 'Fotos'), { recursive: true })
    writeFileSync(join(folder, 'Originais', '21-45-08_1.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    writeFileSync(join(folder, 'Fotos', '21-45-08_1.jpg'), Buffer.from([0xff, 0xd8, 0x00, 0xd9]))
    let open = makeOpenEvent(folder)
    const urlFor = vi.fn(() => 'http://192.168.137.1:4820/p/tok123')
    const resolve = createGalleryShareResolver({
      session: { openEvent: () => open },
      share: {
        state: () => ({ status: 'running', error: null, host: '192.168.137.1', port: 4820, ssid: 'Festa', wifiQr: 'WIFI:S:Festa;;', url: null, hotspotFailed: false, firewallBlocked: false, revision: 1 }),
        urlFor,
      },
    })

    await expect(resolve(FILE_NAME)).resolves.toEqual({
      url: 'http://192.168.137.1:4820/p/tok123',
      wifiQr: 'WIFI:S:Festa;;',
      ssid: 'Festa',
      reason: 'ok',
    })
    const pending = resolve(FILE_NAME)
    open = makeOpenEvent(folder)
    await expect(pending).resolves.toMatchObject({ url: null })
    expect(urlFor).toHaveBeenCalledTimes(1)
    expect(urlFor).toHaveBeenCalledWith({
      fileName: FILE_NAME,
      photos: [{ index: 1, path: join(folder, 'Originais', '21-45-08_1.jpg') }],
    })
  })

  it('returns server-off when sharing is disabled', async () => {
    const resolve = createGalleryShareResolver({
      session: { openEvent: () => makeOpenEvent(folder) },
      share: {
        state: () => ({ status: 'off', error: null, host: null, port: 4820, ssid: '', wifiQr: null, url: null, hotspotFailed: false, firewallBlocked: false, revision: 0 }),
        urlFor: () => null,
      },
    })

    await expect(resolve(FILE_NAME)).resolves.toEqual({ url: null, wifiQr: null, ssid: '', reason: 'server-off' })
  })

  it('returns no-photos when the montage has no saved originals or framed copies', async () => {
    const resolve = createGalleryShareResolver({
      session: { openEvent: () => makeOpenEvent(folder) },
      share: {
        state: () => ({ status: 'running', error: null, host: '192.168.137.1', port: 4820, ssid: '', wifiQr: null, url: null, hotspotFailed: false, firewallBlocked: false, revision: 1 }),
        urlFor: () => 'http://192.168.137.1:4820/p/tok123',
      },
    })

    await expect(resolve(FILE_NAME)).resolves.toEqual({ url: null, wifiQr: null, ssid: '', reason: 'no-photos' })
  })
})
