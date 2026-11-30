import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionState } from '@shared/ipc'
import type { PrintResult, Printer } from '../print'
import type { OpenEvent } from '../session'
import { createGalleryReprinter } from './gallery'

const FILE_NAME = '21-45-08.jpg'

function makeOpenEvent(folder: string): OpenEvent {
  return {
    name: 'Festa',
    mode: 'two-strips',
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
    mode: 'two-strips',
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
