import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { guideBoxes } from '@shared/layout'
import { readConfig, saveBoxes } from './config'
import { importTemplate, listTemplates, readTemplate } from './templates'

const image = (width: number, height: number, format: 'png' | 'jpeg' | 'webp' = 'png') =>
  sharp({ create: { width, height, channels: 3, background: '#808080' } }).toFormat(format).toBuffer()

describe('templates (RF01)', () => {
  it('stores a 1844×1240 PNG', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-tpl-'))
    const result = await importTemplate(dir, 'Tema.png', await image(1844, 1240))
    expect(result).toMatchObject({ ok: true, template: { fileName: 'Tema.png', width: 1844, height: 1240 } })
    expect(await readdir(join(dir, 'templates'))).toEqual(['two-strips.png'])
    expect((await listTemplates(dir))?.fileName).toBe('Tema.png')
  })

  it('a new template drops the fixed boxes: each template keeps its own (DESIGN §6)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-tpl-'))
    await saveBoxes(dir, guideBoxes())
    await importTemplate(dir, 'A.png', await image(1844, 1240))
    expect((await readConfig(dir)).boxes).toBeUndefined()
  })

  it('rejects another size with the size read, and keeps the previous template', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-tpl-'))
    await importTemplate(dir, 'A.png', await image(1844, 1240))
    expect(await importTemplate(dir, 'B.png', await image(1200, 1800))).toEqual({ ok: false, reason: 'size', width: 1200, height: 1800 })
    expect((await readTemplate(dir))?.fileName).toBe('A.png')
  })

  it('rejects other formats and unreadable bytes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-tpl-'))
    expect(await importTemplate(dir, 'a.webp', await image(1844, 1240, 'webp'))).toEqual({ ok: false, reason: 'format' })
    expect(await importTemplate(dir, 'a.png', new Uint8Array([1, 2, 3]))).toEqual({ ok: false, reason: 'unreadable' })
    // A PDF (like the client's Canva export) gets its own reason, and nothing is stored.
    expect(await importTemplate(dir, 'template.pdf', new TextEncoder().encode('%PDF-1.4\n1 0 obj'))).toEqual({ ok: false, reason: 'pdf' })
    expect(await listTemplates(dir)).toBeNull()
  })
})
