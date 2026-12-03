import { randomBytes } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { FRAMED_DIR, ORIGINALS_DIR, ORIGINAL_INDEXES, isMontageFileName, originalFileName, type OriginalIndex } from '@shared/files'

export type SharedEvent = { token: string; name: string; folder: string }

/**
 * The open event's gallery token (DESIGN §17), in memory only. One event, one token: opening the
 * same folder again keeps it, another event replaces it, and `close` (on `Encerrar evento`) forgets
 * it so its URL answers 404 from then on. A fresh app start never reuses an old token.
 */
export function createEventGallery(random: () => string = () => randomBytes(16).toString('base64url')) {
  let current: SharedEvent | null = null
  return {
    open(event: { name: string; folder: string }): SharedEvent {
      if (current?.folder === event.folder) return current
      current = { token: random(), name: event.name, folder: event.folder }
      return current
    },
    get: (token: string): SharedEvent | null => (current && current.token === token ? current : null),
    current: (): SharedEvent | null => current,
    close(): void {
      current = null
    },
  }
}

export type EventGallery = ReturnType<typeof createEventGallery>

/**
 * The path of a montage inside the event folder, or `null`: only an `HH-mm-ss.jpg` name, resolved
 * and checked to stay directly inside `folder`, so no `..`, separator or absolute path gets out.
 */
export function resolveEventFile(folder: string, fileName: string): string | null {
  if (!isMontageFileName(fileName)) return null
  const root = resolve(folder)
  const path = resolve(root, fileName)
  const rel = relative(root, path)
  if (!rel || rel.startsWith('..') || isAbsolute(rel) || rel !== fileName) return null
  return path
}

/** The path of original `index` of the round `montage` in the event's `Originais/`, or `null` (same checks). */
export function resolveOriginalFile(folder: string, montage: string, index: OriginalIndex): string | null {
  if (!resolveEventFile(folder, montage)) return null
  const root = resolve(folder, ORIGINALS_DIR)
  const fileName = originalFileName(montage, index)
  const path = resolve(root, fileName)
  const rel = relative(root, path)
  if (rel !== fileName || isAbsolute(rel)) return null
  return path
}

/**
 * What a guest gets for an original's path: its framed copy in the event's `Fotos/` (cut as on the
 * montage, DESIGN §17) once written, otherwise the original (a round from before, or the second it
 * takes to write them).
 */
export async function guestPhotoPath(original: string): Promise<string> {
  const framed = join(dirname(dirname(original)), FRAMED_DIR, basename(original))
  return (await stat(framed).catch(() => null))?.isFile() ? framed : original
}

/** Which originals of each round exist on disk, for the gallery page (rounds without any are dropped). */
export async function listOriginals(folder: string, montages: readonly string[]): Promise<{ fileName: string; indexes: OriginalIndex[] }[]> {
  const present = new Set(await readdir(join(folder, ORIGINALS_DIR)).catch(() => [] as string[]))
  return montages.map((fileName) => ({ fileName, indexes: ORIGINAL_INDEXES.filter((index) => present.has(originalFileName(fileName, index))) }))
}

