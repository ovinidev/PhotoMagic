import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createSimulatedPrinter } from './SimulatedPrinter'
import { ticketFor } from './types'

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'fotomagica-print-'))
  const jpegPath = join(root, '21-45-08.jpg')
  await writeFile(jpegPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
  return { root, jpegPath, dir: join(root, 'simulated-prints') }
}

describe('SimulatedPrinter', () => {
  it('copies the JPEG and writes the ticket, one pair per print', async () => {
    const { jpegPath, dir } = await setup()
    const printer = createSimulatedPrinter({ dir, flags: { status: 'ready', cut: 'supported', delayMs: 0 } })
    expect(await printer.print(ticketFor(jpegPath, 3))).toEqual({ ok: true })
    expect(await printer.print(ticketFor(jpegPath, 1))).toEqual({ ok: true })
    expect((await readdir(dir)).sort()).toEqual(['001-21-45-08.jpg', '001-21-45-08.json', '002-21-45-08.jpg', '002-21-45-08.json'])
    expect(JSON.parse(await readFile(join(dir, '001-21-45-08.json'), 'utf8'))).toEqual({ jpegPath, copies: 3 })
  })

  it.each(['offline', 'no-paper', 'no-ribbon'] as const)('reports %s and prints nothing', async (status) => {
    const { jpegPath, dir } = await setup()
    const printer = createSimulatedPrinter({ dir, flags: { status, cut: 'supported', delayMs: 0 } })
    expect(await printer.status()).toEqual({ kind: status })
    expect(await printer.print(ticketFor(jpegPath, 1))).toMatchObject({ ok: false, reason: status })
    await expect(readdir(dir)).rejects.toThrow()
  })

  it('returns cut-unavailable when the driver refuses the cut', async () => {
    const { jpegPath, dir } = await setup()
    const printer = createSimulatedPrinter({ dir, flags: { status: 'ready', cut: 'unsupported', delayMs: 0 } })
    expect(await printer.print(ticketFor(jpegPath, 1))).toMatchObject({ ok: false, reason: 'cut-unavailable' })
  })

  it('changes its state at runtime, so a retry can succeed', async () => {
    const { jpegPath, dir } = await setup()
    const printer = createSimulatedPrinter({ dir, flags: { status: 'no-paper', cut: 'unsupported', delayMs: 0 } })
    expect(await printer.print(ticketFor(jpegPath, 1))).toMatchObject({ ok: false, reason: 'no-paper' })
    printer.setFlags({ status: 'ready' })
    expect(await printer.status()).toEqual({ kind: 'ready' })
    expect(await printer.print(ticketFor(jpegPath, 1))).toMatchObject({ ok: false, reason: 'cut-unavailable' })
    printer.setFlags({ cut: 'supported', delayMs: 0 })
    expect(await printer.print(ticketFor(jpegPath, 1))).toEqual({ ok: true })
  })
})
