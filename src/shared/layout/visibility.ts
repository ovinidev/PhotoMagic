import { PHOTO_INDEXES, type Slot } from './types'

export function visiblePhotos(slots: readonly Slot[]) {
  return PHOTO_INDEXES.filter((photo) => slots.some((slot) => !slot.hidden && slot.photo === photo))
}

export const MIN_PHOTOS = 2

/** Older layouts may have fewer than two assigned images. */
export function roundSize(slots: readonly Slot[]) {
  return Math.max(MIN_PHOTOS, visiblePhotos(slots).length)
}

/** Keep box order and saved assignments intact. Only the event uses consecutive capture numbers. */
export function roundSlots(slots: readonly Slot[]): Slot[] {
  const photos = visiblePhotos(slots)
  return slots.map((slot) => {
    const photo = slot.hidden || slot.photo === null ? null : PHOTO_INDEXES[photos.indexOf(slot.photo)]!
    return { ...slot, photo }
  })
}
