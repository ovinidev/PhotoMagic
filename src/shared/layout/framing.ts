import type { Size } from '../capture'
import { clampFraming, planSlot, slotBounds, slotCenter, type Framing, type PhotoSlot } from './geometry'
import { rotateVector } from './gesture'
import type { Slot } from './types'

/**
 * Round framing gestures as pure numbers (RF09, DESIGN §8). The slot stays still; only the photo
 * inside it moves, zooms and turns. Pointer deltas come in sheet pixels.
 */

type Point = { x: number; y: number }

/**
 * The capture the gestures assume: the 1920×1080 request stood upright. It only sets how far a drag
 * pans; the montage itself uses the real capture size.
 */
export const ASSUMED_PHOTO: Size = { width: 1080, height: 1920 }

/** Rotation snaps to 0° within this many degrees, so a straight photo is easy to get back. */
export const FRAMING_ROTATION_SNAP = 3

/**
 * The framing after dragging the photo by `delta` on the sheet. The photo follows the pointer: the
 * delta is read in the photo's own axes (slot angle plus framing rotation) and turned into pan, so a
 * drag to the right moves the photo to the right at any angle. Pan stays in -1..1, so the slot stays
 * covered; an axis with no spare photo does not move.
 */
export function panFraming(origin: Framing, slot: PhotoSlot, delta: Point, photo: Size = ASSUMED_PHOTO): Framing {
  const plan = planSlot(slot, photo, origin)
  const local = rotateVector(delta, -(slot.angle + origin.rotation))
  const spareX = (plan.resize.width - plan.extract.width) / 2
  const spareY = (plan.resize.height - plan.extract.height) / 2
  return clampFraming({
    ...origin,
    panX: spareX > 0 ? origin.panX - local.x / spareX : origin.panX,
    panY: spareY > 0 ? origin.panY - local.y / spareY : origin.panY,
  })
}

/** Nudge along the sheet Y axis, zooming in slightly if cover leaves no room in that direction. */
export function moveFramingVertical(origin: Framing, slot: PhotoSlot, direction: -1 | 1, photo: Size = ASSUMED_PHOTO): Framing {
  const local = rotateVector({ x: 0, y: direction }, -(slot.angle + origin.rotation))
  const halfSpare = (framing: Framing) => {
    const { resize, extract } = planSlot(slot, photo, framing)
    return { x: (resize.width - extract.width) / 2, y: (resize.height - extract.height) / 2 }
  }
  const spare = halfSpare(origin)
  const needsX = Math.abs(local.x) > 1e-6
  const needsY = Math.abs(local.y) > 1e-6
  const blockedX = needsX && spare.x === 0
  const blockedY = needsY && spare.y === 0
  const start = blockedX || blockedY
    ? zoomFraming({ ...origin, panX: spare.x === 0 ? 0 : origin.panX, panY: spare.y === 0 ? 0 : origin.panY }, 1.1)
    : origin
  const room = start === origin ? spare : halfSpare(start)

  // Cap the whole move at the first crop edge, so it stays vertical even on a rotated photo.
  const limitX = needsX ? (room.x * (1 + Math.sign(local.x) * start.panX)) / Math.abs(local.x) : Infinity
  const limitY = needsY ? (room.y * (1 + Math.sign(local.y) * start.panY)) / Math.abs(local.y) : Infinity
  const distance = Math.min(slotBounds(slot).height * 0.04, limitX, limitY)
  return panFraming(start, slot, { x: 0, y: direction * distance }, photo)
}

/** The framing zoomed by `factor` (wheel or buttons), kept in 1..3. */
export function zoomFraming(origin: Framing, factor: number): Framing {
  return clampFraming({ ...origin, zoom: origin.zoom * factor })
}

/** Zoom factor of one wheel event: scrolling up (negative `deltaY`) zooms in. */
export function wheelZoomFactor(deltaY: number): number {
  return Math.exp(-deltaY / 500)
}

/**
 * The framing turned by the rotation handle: the angle the pointer swept around the slot center
 * since `start`. Snaps to 0° within 3°, unless `alt` is held.
 */
export function rotateFraming(origin: Framing, slot: Slot, start: Point, pointer: Point, { alt = false }: { alt?: boolean } = {}): Framing {
  const center = slotCenter(slot)
  const from = Math.atan2(start.y - center.y, start.x - center.x)
  const to = Math.atan2(pointer.y - center.y, pointer.x - center.x)
  return turnFraming(origin, ((to - from) * 180) / Math.PI, { alt })
}

/** The framing turned by `degrees` clockwise, folded into -180..180 and snapped to 0° within 3°. */
export function turnFraming(origin: Framing, degrees: number, { alt = false }: { alt?: boolean } = {}): Framing {
  const next = clampFraming({ ...origin, rotation: origin.rotation + degrees })
  const rotation = !alt && Math.abs(next.rotation) <= FRAMING_ROTATION_SNAP ? 0 : Math.round(next.rotation * 10) / 10
  return { ...next, rotation }
}

/**
 * The framing after a two-finger gesture on the photo (touch screen): the fingers moved from
 * `start` to `now`. Spreading them zooms by the ratio of the distances, twisting turns by the angle
 * the line between them swept (snaps to 0° within 3°), and moving both drags by their midpoint.
 */
export function pinchFraming(origin: Framing, slot: PhotoSlot, start: readonly [Point, Point], now: readonly [Point, Point]): Framing {
  const span = (pair: readonly [Point, Point]) => Math.hypot(pair[1].x - pair[0].x, pair[1].y - pair[0].y)
  const angle = (pair: readonly [Point, Point]) => Math.atan2(pair[1].y - pair[0].y, pair[1].x - pair[0].x)
  const mid = (pair: readonly [Point, Point]) => ({ x: (pair[0].x + pair[1].x) / 2, y: (pair[0].y + pair[1].y) / 2 })
  const from = span(start)
  const zoomed = from > 0 ? zoomFraming(origin, span(now) / from) : origin
  const turned = turnFraming(zoomed, ((angle(now) - angle(start)) * 180) / Math.PI)
  const a = mid(start)
  const b = mid(now)
  return panFraming(turned, slot, { x: b.x - a.x, y: b.y - a.y })
}
