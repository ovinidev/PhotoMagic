export type DiskStorageInfo = {
  freeBytes: number
  totalBytes: number
}

export const BYTES_PER_GB = 1024 ** 3
export const DISK_LOW_BYTES = 5 * BYTES_PER_GB
export const DISK_LOW_RATIO = 0.1
export const DISK_REFRESH_MS = 60_000

/** True when free space is below 5 GB or below 10% of the drive. */
export function isDiskSpaceLow(storage: DiskStorageInfo): boolean {
  if (storage.freeBytes < DISK_LOW_BYTES) return true
  if (storage.totalBytes > 0 && storage.freeBytes / storage.totalBytes < DISK_LOW_RATIO) return true
  return false
}

/** Formats bytes in GB matching Windows Explorer units (1024^3) and pt-BR decimal comma for values under 10 GB. */
export function formatGigabytes(bytes: number): string {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0
  const gb = safe / BYTES_PER_GB
  if (gb === 0 || gb >= 10) return `${Math.round(gb)} GB`
  const rounded = Math.round(gb * 10) / 10
  if (rounded >= 10) return `${Math.round(rounded)} GB`
  const formatted = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace('.', ',')
  return `${formatted} GB`
}

export function formatDiskStorage(storage: DiskStorageInfo): string {
  return `${formatGigabytes(storage.freeBytes)} livres de ${formatGigabytes(storage.totalBytes)}`
}
