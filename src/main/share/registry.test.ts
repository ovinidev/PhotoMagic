import { describe, expect, it } from 'vitest'
import { SHARE_TOKEN_PATTERN } from '@shared/share'
import { createShareRegistry } from './registry'

describe('share registry', () => {
  it('hands out URL-safe 128-bit tokens that map only to the registered file', () => {
    const registry = createShareRegistry()
    const token = registry.add({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: 'C:\\Users\\op\\Desktop\\Festa\\Originais\\21-45-08_1.jpg' }] })
    expect(token).toMatch(SHARE_TOKEN_PATTERN)
    expect(registry.get(token)?.fileName).toBe('21-45-08.jpg')
    expect(registry.get('AAAAAAAAAAAAAAAAAAAAAA')).toBeNull()
    expect(registry.get('../21-45-08.jpg')).toBeNull()
  })

  it('drops the oldest entry past the cap and forgets everything on clear', () => {
    const registry = createShareRegistry(2)
    const first = registry.add({ fileName: 'a.jpg', photos: [] })
    registry.add({ fileName: 'b.jpg', photos: [] })
    registry.add({ fileName: 'c.jpg', photos: [] })
    expect(registry.get(first)).toBeNull()
    expect(registry.size).toBe(2)
    registry.clear()
    expect(registry.size).toBe(0)
  })

  it('keeps 600+ rounds alive by default until clear', () => {
    const registry = createShareRegistry()
    const first = registry.add({ fileName: '00-00-01.jpg', photos: [] })
    for (let i = 0; i < 605; i++) registry.add({ fileName: `00-00-${i}.jpg`, photos: [] })
    expect(registry.size).toBe(606)
    expect(registry.get(first)?.fileName).toBe('00-00-01.jpg')
    registry.clear()
    expect(registry.get(first)).toBeNull()
    expect(registry.size).toBe(0)
  })

  it('reuses the existing token when the same montage fileName is added again', () => {
    const registry = createShareRegistry()
    const first = registry.add({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: 'C:\\a\\21-45-08_1.jpg' }] })
    const second = registry.add({ fileName: '21-45-08.jpg', photos: [{ index: 1, path: 'C:\\a\\21-45-08_1.jpg' }] })
    expect(second).toBe(first)
    expect(registry.size).toBe(1)
  })
})
