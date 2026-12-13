import { describe, expect, it } from 'vitest'
import { BYTES_PER_GB, formatDiskStorage, formatGigabytes, isDiskSpaceLow } from './diskStorage'

describe('diskStorage', () => {
  describe('formatGigabytes', () => {
    it('formats >= 10 GB as rounded integers', () => {
      expect(formatGigabytes(45 * BYTES_PER_GB)).toBe('45 GB')
      expect(formatGigabytes(256.4 * BYTES_PER_GB)).toBe('256 GB')
      expect(formatGigabytes(10 * BYTES_PER_GB)).toBe('10 GB')
    })

    it('formats values under 10 GB with one pt-BR decimal when non-integer', () => {
      expect(formatGigabytes(4.5 * BYTES_PER_GB)).toBe('4,5 GB')
      expect(formatGigabytes(0.8 * BYTES_PER_GB)).toBe('0,8 GB')
      expect(formatGigabytes(5 * BYTES_PER_GB)).toBe('5 GB')
      expect(formatGigabytes(9.96 * BYTES_PER_GB)).toBe('10 GB')
    })

    it('handles zero, negative, and non-finite inputs safely', () => {
      expect(formatGigabytes(0)).toBe('0 GB')
      expect(formatGigabytes(-100)).toBe('0 GB')
      expect(formatGigabytes(Number.NaN)).toBe('0 GB')
    })
  })

  describe('formatDiskStorage', () => {
    it('formats free and total space in pt-BR', () => {
      expect(formatDiskStorage({ freeBytes: 45 * BYTES_PER_GB, totalBytes: 256 * BYTES_PER_GB })).toBe(
        '45 GB livres de 256 GB',
      )
      expect(formatDiskStorage({ freeBytes: 3.2 * BYTES_PER_GB, totalBytes: 128 * BYTES_PER_GB })).toBe(
        '3,2 GB livres de 128 GB',
      )
    })
  })

  describe('isDiskSpaceLow', () => {
    it('returns false when above both 5 GB and 10%', () => {
      expect(isDiskSpaceLow({ freeBytes: 45 * BYTES_PER_GB, totalBytes: 256 * BYTES_PER_GB })).toBe(false)
      expect(isDiskSpaceLow({ freeBytes: 5 * BYTES_PER_GB, totalBytes: 50 * BYTES_PER_GB })).toBe(false)
    })

    it('returns true when free space is under 5 GB', () => {
      expect(isDiskSpaceLow({ freeBytes: 4.9 * BYTES_PER_GB, totalBytes: 20 * BYTES_PER_GB })).toBe(true)
    })

    it('returns true when free space is under 10% even if >= 5 GB', () => {
      expect(isDiskSpaceLow({ freeBytes: 20 * BYTES_PER_GB, totalBytes: 256 * BYTES_PER_GB })).toBe(true)
    })
  })
})
