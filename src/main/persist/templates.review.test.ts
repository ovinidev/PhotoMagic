import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { renderSheet } from '../compose/renderSheet'
import { TWO_STRIPS_SEED } from '@shared/layout'
import { importTemplate, readTemplate } from './templates'

describe('importTemplate with a truncated file', () => {
  it('refuses a 1844×1240 PNG whose pixel data is cut off, and keeps nothing', async () => {
    const userData = await mkdtemp(join(tmpdir(), 'fm-review-'))
    const full = await sharp({ create: { width: 1844, height: 1240, channels: 3, background: '#3366cc' } }).png().toBuffer()
    const truncated = full.subarray(0, Math.floor(full.length / 2))
    const result = await importTemplate(userData, 'fundo.png', truncated).catch((error: Error) => `threw: ${error.message}`)
    expect(result).toEqual({ ok: false, reason: 'unreadable' })
    const stored = await readTemplate(userData)
    expect(stored).toBeNull()
    if (stored) await renderSheet({ template: stored.bytes, slots: TWO_STRIPS_SEED, photos: {} }, { kind: 'montage' })
  })
})
