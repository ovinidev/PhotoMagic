import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp, { type Metadata } from 'sharp'
import type { TemplateImportResult, TemplateInfo, Templates } from '@shared/ipc'
import { checkTemplate, isPdf } from '@shared/template'
import { TEMPLATES_DIR, readConfig, updateConfig } from './config'

/**
 * The background (PRD §6.1): a 1844×1240 PNG or JPEG copied into `userData/templates/`, never into
 * the event folder (RF02).
 */

const THUMBNAIL_WIDTH = 922

async function thumbnail(bytes: Uint8Array): Promise<Buffer> {
  return sharp(bytes).resize({ width: THUMBNAIL_WIDTH }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer()
}

async function info(fileName: string, bytes: Uint8Array): Promise<TemplateInfo> {
  const meta = await sharp(bytes).metadata()
  return { fileName, width: meta.width, height: meta.height, preview: await thumbnail(bytes) }
}

export async function importTemplate(userData: string, fileName: string, bytes: Uint8Array): Promise<TemplateImportResult> {
  if (isPdf(bytes)) return { ok: false, reason: 'pdf' }
  let meta: Metadata
  try {
    meta = await sharp(bytes).metadata()
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
  const check = checkTemplate({ format: meta.format, width: meta.width, height: meta.height })
  if (!check.ok) return check.reason === 'size' ? { ok: false, reason: 'size', width: check.width, height: check.height } : { ok: false, reason: 'format' }

  // The header can be fine while the pixel data is cut off: decode the whole image (the preview)
  // before anything is written, so a broken file is refused and never stored.
  let preview: Buffer
  try {
    preview = await thumbnail(bytes)
  } catch {
    return { ok: false, reason: 'unreadable' }
  }

  const file = `two-strips.${meta.format === 'png' ? 'png' : 'jpg'}`
  await mkdir(join(userData, TEMPLATES_DIR), { recursive: true })
  await writeFile(join(userData, TEMPLATES_DIR, file), bytes)
  // A new template brings its own boxes: the operator's boxes for the old one no longer apply.
  await updateConfig(userData, (config) => {
    const { boxes: _dropped, ...rest } = config
    return { ...rest, template: { file, fileName } }
  })
  return { ok: true, template: { fileName, width: meta.width, height: meta.height, preview } }
}

/** The stored template bytes, or `null` when none was imported or the file is gone. */
export async function readTemplate(userData: string): Promise<{ bytes: Buffer; fileName: string } | null> {
  const ref = (await readConfig(userData)).template
  if (!ref) return null
  try {
    return { bytes: await readFile(join(userData, TEMPLATES_DIR, ref.file)), fileName: ref.fileName }
  } catch {
    return null
  }
}

export async function listTemplates(userData: string): Promise<Templates> {
  const stored = await readTemplate(userData)
  if (!stored) return null
  try {
    return await info(stored.fileName, stored.bytes)
  } catch {
    return null
  }
}
