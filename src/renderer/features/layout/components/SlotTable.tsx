import { useEffect, useRef } from 'react'
import { MIN_PHOTOS, MIN_SLOT_SIZE, PHOTO_INDEXES, visiblePhotos, roundSlot, type PhotoIndex, type Slot } from '@shared/layout'
import { cn } from '@renderer/shared/utils/cn'
import { LAYOUT_COPY } from '../copy'
import { BOX_FIELDS, NUMBER_FIELDS, fieldKey, fieldValue, paintSlot, printedSizeText, type LiveRegistry, type NumberField } from '../utils/livePaint'
import { boxSlotId } from '../utils/boxes'
import { replaceSlot } from '../utils/history'
import { photoColor } from '../utils/slotColors'

/** The largest corner radius the editor takes, in sheet pixels (the saved schema allows 500). */
const MAX_RADIUS = 500

/**
 * A typed number for a field, or `null` while the text is not a valid value yet. A radius past half
 * the box's shorter side draws no rounder (the corner would just stop growing), so it is brought
 * down to that half: the field always shows the corner the print gets.
 */
function parseField(field: NumberField, text: string, slot: Slot): number | null {
  if (!/^-?\d+$/.test(text.trim())) return null
  const value = Number(text)
  if (!Number.isFinite(value)) return null
  if ((field === 'width' || field === 'height') && value < MIN_SLOT_SIZE) return null
  if (field === 'radius') {
    if (value < 0 || value > MAX_RADIUS) return null
    return Math.min(value, Math.floor(Math.min(slot.width, slot.height) / 2))
  }
  return value
}

/**
 * One number of one slot. Uncontrolled: the drag writes `value` directly (`paintSlot`), typing moves
 * the card live through the same path, and Enter or leaving the field commits one step.
 */
function SlotNumber({
  slot,
  disabled,
  field,
  registry,
  onSelect,
  onCommit,
}: {
  slot: Slot
  disabled: boolean
  field: NumberField
  registry: LiveRegistry
  onSelect: () => void
  onCommit: (slot: Slot) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const key = fieldKey(slot.id, field)
  const value = fieldValue(slot, field)
  const label = LAYOUT_COPY.fieldLabel(LAYOUT_COPY.columns[field], LAYOUT_COPY.itemLabel(slot.id))

  useEffect(() => {
    const input = ref.current
    if (!input) return
    registry.fields.set(key, input)
    return () => {
      registry.fields.delete(key)
    }
  }, [registry, key])

  // A committed change (release, Undo, Restaurar padrão) shows here, unless the operator is typing.
  useEffect(() => {
    const input = ref.current
    if (input && input !== document.activeElement) input.value = String(value)
  }, [value])

  const draft = (): Slot | null => {
    const parsed = parseField(field, ref.current?.value ?? '', slot)
    return parsed === null ? null : roundSlot({ ...slot, [field]: parsed })
  }

  const commit = () => {
    const next = draft()
    if (next) {
      onCommit(next)
      // A value brought into range (a radius past half the side) shows as it was saved.
      if (ref.current) ref.current.value = String(fieldValue(next, field))
    } else {
      paintSlot(registry, slot)
      if (ref.current) ref.current.value = String(value)
    }
  }

  return (
    <input
      ref={ref}
      type="text"
      disabled={disabled}
      inputMode="numeric"
      defaultValue={String(value)}
      aria-label={label}
      data-testid={`field-${slot.id.replace(':', '-')}-${field}`}
      className={cn(
        'h-8 w-full min-w-0 disabled:opacity-50 rounded-[8px] border border-line bg-bg-raised px-1 text-right text-[13px] text-ink tabular-nums group-aria-selected:border-selection/40',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink',
      )}
      onFocus={onSelect}
      onChange={() => {
        const next = draft()
        if (next) paintSlot(registry, next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit()
        if (event.key === 'Escape') {
          event.stopPropagation()
          if (ref.current) ref.current.value = String(value)
          paintSlot(registry, slot)
        }
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1)
          const base = parseField(field, ref.current?.value ?? '', slot) ?? value
          const next = parseField(field, String(base + step), slot)
          if (next !== null) onCommit(roundSlot({ ...slot, [field]: next }))
        }
      }}
      onBlur={commit}
    />
  )
}

/** The printed size of one fixed box. A drag writes it directly, like the numbers (`paintSlot`). */
function PrintedSize({ box, registry }: { box: Slot; registry: LiveRegistry }) {
  const ref = useRef<HTMLSpanElement>(null)
  const text = printedSizeText(box)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    registry.sizes.set(box.id, element)
    return () => {
      registry.sizes.delete(box.id)
    }
  }, [registry, box.id])

  // The drag may have left another text in the DOM, which React would not see.
  useEffect(() => {
    if (ref.current) ref.current.textContent = text
  }, [box, text])

  return <span ref={ref} data-testid={`printed-size-${boxSlotId(box.id)}`}>{text}</span>
}

/**
 * The numbers panel, one row per slot, in the current app's order: Image, Left, Top, Width, Height,
 * Angle (Figure 5). Image picks photo 1, 2, 3 or `Nenhuma`. `variant="boxes"` is the same table for
 * the fixed gray boxes: Left, Top, Width, Height and Radius (the photos' rounded corners),
 * then the size of the photo on paper, in cm.
 */
export function SlotTable({
  slots,
  selectedId,
  registry,
  onSelect,
  onCommit,
  cards: layout = slots,
  variant = 'cards',
}: {
  slots: readonly Slot[]
  selectedId: string | null
  registry: LiveRegistry
  onSelect: (id: string) => void
  onCommit: (slot: Slot) => void
  cards?: readonly Slot[]
  variant?: 'cards' | 'boxes'
}) {
  const { columns } = LAYOUT_COPY
  const cards = variant === 'cards'
  const fields: readonly NumberField[] = cards ? NUMBER_FIELDS : BOX_FIELDS
  return (
    <table className="w-full table-fixed border-separate border-spacing-x-1 border-spacing-y-1 text-[13px]" data-testid={cards ? 'slot-table' : 'box-table'}>
      <colgroup>
        <col className="w-[68px]" />
        {cards ? <col className="w-[56px]" /> : null}
        {fields.map((field) => (
          <col key={field} />
        ))}
        {cards ? null : <col className="w-[60px]" />}
      </colgroup>
      <thead>
        <tr className="text-left text-[11px] font-medium text-ink-soft">
          <th scope="col" className="sr-only">
            {columns.slot}
          </th>
          {cards ? (
            <th scope="col" className="px-1 font-medium">
              {columns.photo}
            </th>
          ) : null}
          {fields.map((field) => (
            <th key={field} scope="col" className="text-right font-medium">
              {columns[field]}
            </th>
          ))}
          {cards ? null : (
            <th scope="col" title={LAYOUT_COPY.printedSizeHint} className="text-right font-medium whitespace-nowrap">
              {LAYOUT_COPY.printedSize}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {slots.map((slot) => {
          const label = LAYOUT_COPY.slotLabel(boxSlotId(slot.id))
          const card = layout.find((item) => item.id === boxSlotId(slot.id))
          const hidden = !!card?.hidden
          const selected = !hidden && slot.id === selectedId
          const allowed = (next: Slot) => visiblePhotos(replaceSlot(layout, next)).length >= MIN_PHOTOS
          const blocked = !card || (!hidden && !allowed({ ...card, hidden: true }))
          const action = LAYOUT_COPY.visibility(LAYOUT_COPY.itemLabel(slot.id), hidden)
          return (
            <tr key={slot.id} data-testid={`${cards ? 'slot' : 'box'}-row-${boxSlotId(slot.id)}`} aria-selected={selected} className="group" onPointerDown={hidden ? undefined : () => onSelect(slot.id)}>
              <th
                scope="row"
                className={cn(
                  'rounded-[8px] text-left text-xs font-medium whitespace-nowrap',
                  selected ? 'bg-selection text-white' : 'text-ink',
                )}
              >
                <button
                  type="button"
                  aria-label={action}
                  title={blocked ? LAYOUT_COPY.minimum : action}
                  disabled={blocked}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => card && onCommit({ ...card, hidden: !hidden })}
                  className="inline-flex size-5 cursor-pointer items-center justify-center rounded-full align-middle disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span
                    className={cn('size-2.5 rounded-full border', hidden ? 'border-dashed border-ink' : 'border-ink/30')}
                    style={{ backgroundColor: hidden ? 'transparent' : cards ? photoColor(slot.photo).fill : 'rgb(120 113 108 / 0.6)' }}
                  />
                </button>
                <span className={hidden ? 'text-ink-soft line-through' : undefined}>{label}</span>
              </th>
              {cards ? (
                <td>
                <select
                  aria-label={LAYOUT_COPY.fieldLabel(columns.photo, label)}
                  disabled={hidden}
                  value={slot.photo ?? 'none'}
                  onFocus={() => onSelect(slot.id)}
                  onChange={(event) => {
                    const value = event.target.value
                    onCommit({ ...slot, photo: value === 'none' ? null : (Number(value) as PhotoIndex) })
                  }}
                  className={cn(
                    'h-8 w-full cursor-pointer disabled:opacity-50 rounded-[8px] border border-line bg-bg-raised px-1 text-[13px] text-ink group-aria-selected:border-selection/40',
                    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink',
                  )}
                >
                  {PHOTO_INDEXES.map((photo) => (
                    <option key={photo} value={photo} disabled={!allowed({ ...slot, photo })}>
                      {photo}
                    </option>
                  ))}
                  <option value="none" disabled={!allowed({ ...slot, photo: null })}>{LAYOUT_COPY.photoNone}</option>
                </select>
                </td>
              ) : null}
              {fields.map((field) => (
                <td key={field}>
                  <SlotNumber disabled={hidden} slot={slot} field={field} registry={registry} onSelect={() => onSelect(slot.id)} onCommit={onCommit} />
                </td>
              ))}
              {cards ? null : (
                <td title={LAYOUT_COPY.printedSizeHint} className={cn('text-right text-xs whitespace-nowrap text-ink tabular-nums', hidden && 'opacity-50')}>
                  <PrintedSize box={slot} registry={registry} />
                </td>
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
