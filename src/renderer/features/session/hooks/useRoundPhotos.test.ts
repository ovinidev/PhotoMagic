import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubBridge } from '@renderer/test/bridge'
import { useRoundPhotos } from './useRoundPhotos'

/** A decoded bitmap like the browser's: close() frees it and its size reads 0 after. */
function fakeBitmap() {
  const bitmap = { width: 1080, height: 1920, close: () => Object.assign(bitmap, { width: 0, height: 0 }) }
  return bitmap
}

afterEach(() => vi.unstubAllGlobals())

describe('useRoundPhotos (DESIGN §8)', () => {
  it('keeps each capture size when the three fetches finish together and the bitmaps are closed', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => fakeBitmap()))
    stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    const { result } = renderHook(() => useRoundPhotos(3))
    await waitFor(() => expect(Object.keys(result.current)).toHaveLength(3))
    for (const photo of Object.values(result.current)) expect(photo).toMatchObject({ width: 1080, height: 1920 })
  })
})
