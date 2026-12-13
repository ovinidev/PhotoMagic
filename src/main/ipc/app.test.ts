import type { StatsFs } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { readDiskStorage, type StatfsFn } from './app'

function fakeStatfs(stats: Pick<StatsFs, 'bavail' | 'blocks' | 'bsize'>): StatfsFn {
  return vi.fn(async () => stats as StatsFs) as unknown as StatfsFn
}

describe('readDiskStorage', () => {
  it('computes freeBytes and totalBytes from statfs', async () => {
    const fn = fakeStatfs({ bavail: 1000, blocks: 4000, bsize: 4096 })
    await expect(readDiskStorage('C:/Users/Vini/Desktop', fn)).resolves.toEqual({
      freeBytes: 4_096_000,
      totalBytes: 16_384_000,
    })
  })

  it('returns null quietly when statfs throws', async () => {
    const fn = vi.fn(async () => {
      throw new Error('ENOENT')
    }) as unknown as StatfsFn
    await expect(readDiskStorage('Z:/missing', fn)).resolves.toBeNull()
  })

  it('returns null when totalBytes is zero or non-finite', async () => {
    await expect(readDiskStorage('C:/', fakeStatfs({ bavail: 0, blocks: 0, bsize: 4096 }))).resolves.toBeNull()
    await expect(readDiskStorage('C:/', fakeStatfs({ bavail: Number.NaN, blocks: 100, bsize: 4096 }))).resolves.toBeNull()
  })
})
