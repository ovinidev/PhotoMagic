import { randomBytes } from 'node:crypto'

import type { OriginalIndex } from '@shared/files'

/** One round as the guest sees it: its original photos on disk (never the montage), by number; the server prefers their framed copies. */
export type SharedFile = { fileName: string; photos: readonly { index: OriginalIndex; path: string }[] }

/**
 * Token → one round's original photos on disk, in memory only (DESIGN §17). A token is 128 random bits; only a token
 * handed out here maps to a file, so a URL can never name a path. Tokens stay valid for the whole event
 * (unbounded by default) and `clear()` on `Encerrar evento` forgets them all.
 */
export function createShareRegistry(max = Infinity, random: () => string = () => randomBytes(16).toString('base64url')) {
  const files = new Map<string, SharedFile>()
  const byFileName = new Map<string, string>()
  return {
    add(file: SharedFile): string {
      const existing = byFileName.get(file.fileName)
      if (existing && files.has(existing)) {
        files.set(existing, file)
        return existing
      }
      let token = random()
      while (files.has(token)) token = random()
      files.set(token, file)
      byFileName.set(file.fileName, token)
      while (files.size > max) {
        const oldest = files.keys().next().value as string
        const removed = files.get(oldest)
        files.delete(oldest)
        if (removed && byFileName.get(removed.fileName) === oldest) byFileName.delete(removed.fileName)
      }
      return token
    },
    get: (token: string): SharedFile | null => files.get(token) ?? null,
    clear: () => {
      files.clear()
      byFileName.clear()
    },
    get size() {
      return files.size
    },
  }
}

export type ShareRegistry = ReturnType<typeof createShareRegistry>
