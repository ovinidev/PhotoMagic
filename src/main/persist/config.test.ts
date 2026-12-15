import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TWO_STRIPS_SEED, guideBoxes } from '@shared/layout'
import { CONFIG_FILE, defaultConfig, parseConfig, readConfig, saveBoxes, saveCamera, saveLayout, saveWebcam, updateConfig, writeConfig } from './config'

const ref = { file: 'two-strips.png', fileName: 'Tema Festa.png' }

describe('config.json', () => {
  it('reads the latest queued layout when the editor reopens immediately', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    const slots = TWO_STRIPS_SEED.map((slot) => ({ ...slot, left: slot.left + 1 }))
    const pending = saveLayout(dir, slots)
    expect((await readConfig(dir)).layout).toEqual(slots)
    await pending
  })

  it('falls back to the seeds and no templates when the file is missing or broken', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    expect(await readConfig(dir)).toEqual(defaultConfig())
    await writeFile(join(dir, CONFIG_FILE), '{ not json')
    expect(await readConfig(dir)).toEqual(defaultConfig())
  })

  it('loads a file saved with the removed 1-strip mode as 2 strips, ignoring the 1-strip data', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    const custom = TWO_STRIPS_SEED.map((slot) => ({ ...slot, photo: null }))
    const one = [{ id: 'photo-1', photo: 1, left: 0, top: 0, width: 600, height: 1240, angle: 0 }]
    const old = {
      mode: 'one-strip',
      layouts: { 'one-strip': one, 'two-strips': custom },
      templates: { 'one-strip': { file: 'one-strip.png', fileName: 'Uma.png' }, 'two-strips': ref },
      boxes: { 'one-strip': [{ id: 'x' }] },
    }
    await writeFile(join(dir, CONFIG_FILE), JSON.stringify(old))
    expect(await readConfig(dir)).toEqual({ ...defaultConfig(), layout: custom, template: ref })
    expect(parseConfig({ layouts: { 'one-strip': one }, templates: { 'one-strip': ref } })).toEqual(defaultConfig())
  })

  it('drops an invalid layout or template alone', () => {
    const config = parseConfig({ layouts: { 'two-strips': [{ id: 'x', photo: 7 }] }, templates: { 'two-strips': ref } })
    expect(config.layout).toEqual(TWO_STRIPS_SEED)
    expect(config.template).toEqual(ref)
    expect(parseConfig({ templates: { 'two-strips': { file: '../../evil.png', fileName: 'x' } } }).template).toBeUndefined()
  })

  it('round-trips through disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    const config = { ...defaultConfig(), template: ref, zoom: 1.25 }
    await writeConfig(dir, config)
    expect(await readConfig(dir)).toEqual(config)
    expect(JSON.parse(await readFile(join(dir, CONFIG_FILE), 'utf8')).templates).toEqual({ 'two-strips': ref })
  })

  it('saves the layout without touching the template, under the same key on disk (RF03)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    await writeConfig(dir, { ...defaultConfig(), template: ref })
    const moved = TWO_STRIPS_SEED.map((slot) => ({ ...slot, photo: null }))
    await saveLayout(dir, moved)
    const read = await readConfig(dir)
    expect(read.layout).toEqual(moved)
    expect(read.template).toEqual(ref)
    expect(JSON.parse(await readFile(join(dir, CONFIG_FILE), 'utf8')).layouts).toEqual({ 'two-strips': moved })
  })

  it('keeps the operator zoom of this computer and drops an invalid one alone (DESIGN §3)', () => {
    expect(parseConfig({ zoom: 1.5 }).zoom).toBe(1.5)
    expect(parseConfig({ zoom: 'huge' }).zoom).toBe(1)
    expect(parseConfig({ zoom: 40, templates: { 'two-strips': ref } }).template).toEqual(ref)
    expect(parseConfig({}).zoom).toBe(1)
  })

  it('applies changes that land together one after the other', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    const moved = TWO_STRIPS_SEED.map((slot) => ({ ...slot, top: slot.top + 1 }))
    await Promise.all([
      updateConfig(dir, (config) => ({ ...config, template: ref })),
      saveLayout(dir, moved),
    ])
    const read = await readConfig(dir)
    expect(read.template).toEqual(ref)
    expect(read.layout).toEqual(moved)
  })

  it('keeps the webcam values and the last advertised controls, and drops a broken entry alone (RF15, RNF11)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    await writeConfig(dir, { ...defaultConfig(), template: ref })
    const capabilities = { controls: { brightness: { key: 'brightness', min: 0, max: 255, step: 1 } }, whiteBalanceModes: [], powerLineFrequency: false }
    await saveWebcam(dir, { values: { controls: { brightness: 140 } }, capabilities })
    const config = await readConfig(dir)
    expect(config.webcam).toEqual({ values: { controls: { brightness: 140 } }, capabilities })
    expect(config.template).toEqual(ref)
    expect(parseConfig({ webcam: { values: { controls: { brightness: 'x' } }, capabilities } }).webcam).toEqual({ values: { controls: {} }, capabilities })
  })

  it('saves the fixed boxes and drops a list with the wrong count (DESIGN §6)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    const moved = guideBoxes().map((box) => ({ ...box, rect: { ...box.rect, top: box.rect.top + 10 } }))
    await saveBoxes(dir, moved)
    expect((await readConfig(dir)).boxes).toEqual(moved)
    expect(parseConfig({ boxes: { 'two-strips': moved.slice(0, 2) } }).boxes).toBeUndefined()
  })

  it('saves the preferred camera and drops a broken camera entry alone (DESIGN §5)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-config-'))
    await saveCamera(dir, { deviceId: 'c922', label: 'c922 Pro Stream Webcam' })
    expect((await readConfig(dir)).camera).toEqual({ deviceId: 'c922', label: 'c922 Pro Stream Webcam' })
    expect(parseConfig({ camera: { deviceId: '', label: 'bad' }, templates: { 'two-strips': ref } })).toMatchObject({
      camera: null,
      template: ref,
    })
  })
})