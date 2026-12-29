import type { CSSProperties } from 'react'
import { SHEET } from '@shared/constants'
import { printedSizeCm, type Slot } from '@shared/layout'

/**
 * The fluid path of the editor (DESIGN §7): during a gesture nothing goes through React state, IPC or
 * disk. Each pointer move writes the card's position and the panel's numbers straight to the DOM, in
 * the same frame. React state (and `layout:save`) only change on release.
 */

/** The cards' numbers (Figure 5): position, size and angle. */
export const NUMBER_FIELDS = ['left', 'top', 'width', 'height', 'angle'] as const
/** The fixed gray boxes never turn; their corner radius is the photos' rounded corners. */
export const BOX_FIELDS = ['left', 'top', 'width', 'height', 'radius'] as const
export type NumberField = (typeof NUMBER_FIELDS)[number] | (typeof BOX_FIELDS)[number]
const ALL_FIELDS: readonly NumberField[] = ['left', 'top', 'width', 'height', 'angle', 'radius']

/** A field's value on a slot; a missing radius is a square corner. */
export const fieldValue = (slot: Slot, field: NumberField): number => (field === 'radius' ? (slot.radius ?? 0) : slot[field])

/** A box's corner radius on the sheet, in container units, so it scales with the zoom. */
export const boxRadius = (radius: number | undefined) => `${((radius ?? 0) / SHEET.width) * 100}cqw`

export type LiveRegistry = {
  cards: Map<string, HTMLElement>
  fields: Map<string, HTMLInputElement>
  /** The printed size of each fixed box, in cm. */
  sizes: Map<string, HTMLElement>
}

export const createRegistry = (): LiveRegistry => ({ cards: new Map(), fields: new Map(), sizes: new Map() })
export const fieldKey = (slotId: string, field: NumberField) => `${slotId}:${field}`

const CM_FORMAT = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** A fixed box's size on paper, such as `3,0 × 4,5`. */
export function printedSizeText(box: Slot): string {
  const { width, height } = printedSizeCm(box)
  return `${CM_FORMAT.format(width)} × ${CM_FORMAT.format(height)}`
}

const percent = (value: number, of: number) => `${(value / of) * 100}%`

/** Where the card sits on the sheet, in percent of the sheet, rotated around its center. */
export function slotStyle(slot: Slot): Pick<CSSProperties, 'left' | 'top' | 'width' | 'height' | 'transform'> {
  return {
    left: percent(slot.left, SHEET.width),
    top: percent(slot.top, SHEET.height),
    width: percent(slot.width, SHEET.width),
    height: percent(slot.height, SHEET.height),
    transform: `rotate(${slot.angle}deg)`,
  }
}

/** Writes the slot to its card and to its panel row. Skips the field being typed in. */
export function paintSlot(registry: LiveRegistry, slot: Slot): void {
  const card = registry.cards.get(slot.id)
  if (card) {
    Object.assign(card.style, slotStyle(slot))
    // The number turns back by the card's angle, so it stays upright during a rotation too.
    const number = card.querySelector<HTMLElement>('[data-slot-number]')
    if (number) number.style.transform = `rotate(${-slot.angle}deg)`
    if (card.dataset.fixedBox !== undefined) card.style.borderRadius = boxRadius(slot.radius)
  }
  for (const field of ALL_FIELDS) {
    const input = registry.fields.get(fieldKey(slot.id, field))
    if (input && input !== document.activeElement) input.value = String(fieldValue(slot, field))
  }
  const size = registry.sizes.get(slot.id)
  if (size) size.textContent = printedSizeText(slot)
}

/** Canva's pink, for the alignment guides. */
const GUIDE_COLOR = '#ff2fa6'

/**
 * Draws the alignment guides into their layer straight in the DOM, during a gesture, like
 * `paintSlot`: one thin line across the sheet per guide. Empty guides clear the layer.
 */
export function paintGuides(layer: HTMLElement, guides: { x: readonly number[]; y: readonly number[] }): void {
  layer.replaceChildren(
    ...guides.x.map((x) => guideLine('x', percent(x, SHEET.width))),
    ...guides.y.map((y) => guideLine('y', percent(y, SHEET.height))),
  )
}

function guideLine(axis: 'x' | 'y', at: string): HTMLElement {
  const line = document.createElement('div')
  line.dataset.guide = axis
  Object.assign(line.style, {
    position: 'absolute',
    background: GUIDE_COLOR,
    ...(axis === 'x' ? { left: at, top: '0', bottom: '0', width: '2px', marginLeft: '-1px' } : { top: at, left: '0', right: '0', height: '2px', marginTop: '-1px' }),
  })
  return line
}

