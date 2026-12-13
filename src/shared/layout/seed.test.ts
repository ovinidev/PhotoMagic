import { describe, expect, it } from 'vitest'
import { SHEET } from '../constants'
import { slotBounds, type Rect } from './geometry'
import { CLIENT_BOX_BLEED, SEED_BOXES, TWO_STRIPS_CLIENT_BOXES, TWO_STRIPS_SEED, migrateTwoStrips } from './seed'
import { CUT_LINE_Y } from './types'

const intersects = (a: Rect, b: Rect) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

describe('two-strip seed (RF03)', () => {
  it('has the five slots of the PRD table', () => {
    expect(TWO_STRIPS_SEED.map(({ id, photo, left, top, width, height, angle }) => [id, photo, left, top, width, height, angle])).toEqual([
      ['top-1', 1, 33, 131, 532, 358, 270],
      ['top-2', 2, 445, 131, 532, 358, 270],
      ['top-3', 3, 856, 131, 532, 358, 270],
      ['bottom-1', 1, 62, 733, 602, 402, 270],
      ['bottom-2', 2, 708, 733, 602, 402, 270],
    ])
  })

  it('keeps the standard gray boxes exactly on the client artwork photo boxes, with 1 px of bleed left and right, inside the sheet', () => {
    const bleed = CLIENT_BOX_BLEED
    expect(SEED_BOXES.map(({ left, top, width, height }) => ({ left, top, width, height }))).toEqual(
      TWO_STRIPS_CLIENT_BOXES.map((box) => ({ left: box.left - bleed, top: box.top, width: box.width + 2 * bleed, height: box.height })),
    )
    // Every card sits over its box, centered on it, inside the sheet.
    for (const [i, box] of TWO_STRIPS_SEED.map(slotBounds).entries()) {
      const seat = SEED_BOXES[i]!
      expect(box.left + box.width / 2).toBe(seat.left + seat.width / 2)
      expect(box.top + box.height / 2).toBe(seat.top + seat.height / 2)
      expect(box.left).toBeGreaterThanOrEqual(0)
      expect(box.top).toBeGreaterThanOrEqual(0)
      expect(box.left + box.width).toBeLessThanOrEqual(SHEET.width)
      expect(box.top + box.height).toBeLessThanOrEqual(SHEET.height)
    }
  })

  it('keeps the working cut line y = 620 in the gap between the two strips', () => {
    const [top, , , bottom] = TWO_STRIPS_SEED.map(slotBounds) as [Rect, Rect, Rect, Rect]
    expect(top.top + top.height).toBe(576)
    // The bottom cards stand 602 tall over the 402 tall boxes, so they start higher, at 633.
    expect(bottom.top).toBe(633)
    expect(CUT_LINE_Y).toBeGreaterThan(576)
    expect(CUT_LINE_Y).toBeLessThan(633)
  })

  it('keeps Cima 3 at Angle 270, not the demo leftover', () => {
    expect(TWO_STRIPS_SEED.find((slot) => slot.id === 'top-3')?.angle).toBe(270)
  })

  it('does not overlap Baixo 1 and Baixo 2, nor any two slots', () => {
    const bounds = TWO_STRIPS_SEED.map(slotBounds)
    for (const [i, a] of bounds.entries()) {
      for (const b of bounds.slice(i + 1)) expect(intersects(a, b)).toBe(false)
    }
  })

  it('draws every card standing, top and bottom (client, 2026-11-28), over boxes that keep their shape', () => {
    for (const slot of TWO_STRIPS_SEED.slice(0, 3)) expect(slotBounds(slot)).toMatchObject({ width: 358, height: 532 })
    for (const slot of TWO_STRIPS_SEED.slice(3)) expect(slotBounds(slot)).toMatchObject({ width: 402, height: 602 })
    for (const box of SEED_BOXES.slice(3)) expect(box).toMatchObject({ width: 602, height: 402 })
  })

  it('defaults to photos 1, 2, 3, 1, 2', () => {
    expect(TWO_STRIPS_SEED.map((slot) => slot.photo)).toEqual([1, 2, 3, 1, 2])
  })
})

describe('migrateTwoStrips', () => {
  it('stands the untouched old bottom cards up (Angle 0 → 270), keeping their photo, and leaves edited ones', () => {
    const old = TWO_STRIPS_SEED.map((slot) => (slot.id.startsWith('bottom-') ? { ...slot, angle: 0, photo: slot.id === 'bottom-1' ? (3 as const) : slot.photo } : slot))
    const migrated = migrateTwoStrips(old)
    expect(migrated.map((slot) => slot.angle)).toEqual([270, 270, 270, 270, 270])
    expect(migrated[3]!.photo).toBe(3)
    const edited = old.map((slot) => (slot.id === 'bottom-2' ? { ...slot, left: 700 } : slot))
    expect(migrateTwoStrips(edited)[4]).toEqual(edited[4])
  })
})

