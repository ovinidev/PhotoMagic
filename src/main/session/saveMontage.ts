import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FRAMED_DIR, ORIGINALS_DIR, localTimeStamp, originalFileName, type OriginalIndex } from '@shared/files'

export type SavedPhoto = { index: OriginalIndex; fileName: string; path: string }
export type SavedMontage = { fileName: string; path: string; photos: SavedPhoto[] }

/**
 * Writes the montage as `HH-mm-ss.jpg` (local time) in the event folder, with `-2`, `-3` for the
 * same second (RF12). `wx` never overwrites: a name taken between the listing and the write is
 * retried with the next suffix. The folder is recreated if the operator deleted or moved it during
 * the event: losing the print over a missing folder is worse than bringing it back.
 *
 * Then the round's original captures go to `Originais/` with the montage's name and `_1` … `_3`
 * (DESIGN §17): the guests download those. They never block the print: one that cannot be written
 * is left out and logged.
 */
export async function saveMontage(
  folder: string,
  jpeg: Uint8Array,
  originals: readonly (readonly [OriginalIndex, Uint8Array])[] = [],
  now: () => Date = () => new Date(),
  log: (message: string, error: unknown) => void = () => {},
  signal?: AbortSignal,
): Promise<SavedMontage> {
  const base = localTimeStamp(now())
  signal?.throwIfAborted()
  await mkdir(folder, { recursive: true })
  for (let attempt = 0; attempt < 20; attempt++) {
    const fileName = attempt === 0 ? `${base}.jpg` : `${base}-${attempt + 1}.jpg`
    const path = join(folder, fileName)
    try {
      signal?.throwIfAborted()
      await writeFile(path, jpeg, { flag: 'wx' })
      return { fileName, path, photos: await savePhotos(join(folder, ORIGINALS_DIR), fileName, originals, log, signal) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('Could not find a free montage file name')
}

/**
 * The guests' framed photos (`renderFramedPhotos`) to `Fotos/` with the montage's name and `_1` …
 * `_3` (DESIGN §17), next to the originals, which stay. Same rules: one that fails is logged and left out.
 */
export function saveFramedPhotos(
  folder: string,
  montage: string,
  photos: readonly (readonly [OriginalIndex, Uint8Array])[],
  log: (message: string, error: unknown) => void = () => {},
  signal?: AbortSignal,
): Promise<SavedPhoto[]> {
  return savePhotos(join(folder, FRAMED_DIR), montage, photos, log, signal)
}

async function savePhotos(
  dir: string,
  montage: string,
  originals: readonly (readonly [OriginalIndex, Uint8Array])[],
  log: (message: string, error: unknown) => void,
  signal?: AbortSignal,
): Promise<SavedPhoto[]> {
  if (signal?.aborted || originals.length === 0) return []
  const saved: SavedPhoto[] = []
  try {
    await mkdir(dir, { recursive: true })
  } catch (error) {
    log(`could not create ${dir}`, error)
    return saved
  }
  for (const [index, bytes] of originals) {
    if (signal?.aborted) break
    const fileName = originalFileName(montage, index)
    const path = join(dir, fileName)
    // Written beside it and renamed, so the share server never hands out a half-written photo.
    const partial = `${path}.part`
    try {
      await writeFile(partial, bytes)
      signal?.throwIfAborted()
      await rename(partial, path)
      saved.push({ index, fileName, path })
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined)
      log(`could not write ${path}`, error)
    }
  }
  return saved
}

