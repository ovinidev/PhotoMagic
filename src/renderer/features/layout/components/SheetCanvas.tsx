import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { PRINT_MARGIN, SHEET } from '@shared/constants'
import {
  CUT_LINE_Y,
  RESIZE_HANDLES,
  alignmentGuides,
  angleTowards,
  moveSlot,
  resizeSlot,
  roundSlot,
  snapAngle,
  snapMove,
  snapResize,
  type PrintMode,
  type ResizeHandle,
  type Slot,
} from '@shared/layout'
import { cn } from '@renderer/shared/utils/cn'
import { LAYOUT_COPY } from '../copy'
import { boxRadius, paintGuides, paintSlot, slotStyle, type LiveRegistry } from '../utils/livePaint'
import { photoColor } from '../utils/slotColors'
import { boxSlotId, isBoxId } from '../utils/boxes'

type Gesture =
  | { kind: 'move'; pointerId: number; origin: Slot; start: { x: number; y: number }; draft: Slot }
  | { kind: 'resize'; pointerId: number; origin: Slot; start: { x: number; y: number }; draft: Slot; handle: ResizeHandle }
  | { kind: 'rotate'; pointerId: number; origin: Slot; start: { x: number; y: number }; draft: Slot }

/** Position of each resize handle on the card, in percent of the unrotated card. */
const HANDLE_POSITION: Record<ResizeHandle, { left: string; top: string; cursor: string }> = {
  nw: { left: '0%', top: '0%', cursor: 'nwse-resize' },
  n: { left: '50%', top: '0%', cursor: 'ns-resize' },
  ne: { left: '100%', top: '0%', cursor: 'nesw-resize' },
  e: { left: '100%', top: '50%', cursor: 'ew-resize' },
  se: { left: '100%', top: '100%', cursor: 'nwse-resize' },
  s: { left: '50%', top: '100%', cursor: 'ns-resize' },
  sw: { left: '0%', top: '100%', cursor: 'nesw-resize' },
  w: { left: '0%', top: '50%', cursor: 'ew-resize' },
}

/**
 * The sheet at its real proportion (1844×1240) with the template behind and one numbered, colored
 * card per slot (DESIGN §6 editor model, §7). The selected card has a dashed red border, 8 resize
 * handles and a rotation handle below its bottom center. Under the cards, the fixed gray boxes
 * (`boxes`, ids `box:<slot id>`): the operator moves and resizes them like cards, never turns them.
 * While a box is selected the boxes sit above the cards and the cards let the pointer through.
 * Gestures paint the DOM directly (`paintSlot`) and call `onCommit` once, on release.
 */
export function SheetCanvas({
  mode,
  slots,
  boxes,
  selectedId,
  templateUrl,
  registry,
  onSelect,
  onCommit,
}: {
  mode: PrintMode
  slots: readonly Slot[]
  boxes: readonly Slot[]
  selectedId: string | null
  templateUrl: string | null
  registry: LiveRegistry
  onSelect: (id: string) => void
  onCommit: (slot: Slot) => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const guidesRef = useRef<HTMLDivElement>(null)

  /** Pointer position in sheet pixels. */
  const toSheet = (event: { clientX: number; clientY: number }) => {
    const rect = sheetRef.current!.getBoundingClientRect()
    const scale = rect.width > 0 ? SHEET.width / rect.width : 1
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale }
  }

  const begin = (event: ReactPointerEvent, slot: Slot, kind: Gesture['kind'], handle?: ResizeHandle) => {
    if (event.button !== 0 || gesture.current) return
    event.stopPropagation()
    event.preventDefault()
    onSelect(slot.id)
    sheetRef.current?.setPointerCapture?.(event.pointerId)
    const start = toSheet(event)
    gesture.current =
      kind === 'resize'
        ? { kind, pointerId: event.pointerId, origin: slot, start, draft: slot, handle: handle! }
        : { kind, pointerId: event.pointerId, origin: slot, start, draft: slot }
  }

  const move = (event: ReactPointerEvent) => {
    const current = gesture.current
    if (!current || event.pointerId !== current.pointerId) return
    const point = toSheet(event)
    const delta = { x: point.x - current.start.x, y: point.y - current.start.y }
    const others = [...slots, ...boxes].filter((slot) => slot.id !== current.origin.id)
    const options = { mode, alt: event.altKey }
    let draft: Slot
    if (current.kind === 'move') draft = snapMove(moveSlot(current.origin, delta), others, options)
    else if (current.kind === 'resize') draft = snapResize(resizeSlot(current.origin, current.handle, delta), current.handle, others, options)
    else draft = { ...current.origin, angle: snapAngle(angleTowards(current.origin, point), options) }
    current.draft = roundSlot(draft)
    paintSlot(registry, current.draft)
    // Canva-like guides: the lines the dragged item's edges or center now sit on.
    if (guidesRef.current) paintGuides(guidesRef.current, current.kind === 'rotate' ? { x: [], y: [] } : alignmentGuides(current.draft, others, options))
  }

  const end = (event: ReactPointerEvent, cancelled: boolean) => {
    const current = gesture.current
    if (!current || event.pointerId !== current.pointerId) return
    gesture.current = null
    sheetRef.current?.releasePointerCapture?.(event.pointerId)
    if (guidesRef.current) paintGuides(guidesRef.current, { x: [], y: [] })
    if (cancelled) paintSlot(registry, current.origin)
    else onCommit(current.draft)
  }

  const crossing = mode === 'two-strips'
  const editingBoxes = selectedId !== null && isBoxId(selectedId)

  /** The 8 resize handles of the selected card or box. */
  const resizeHandles = (slot: Slot) =>
    RESIZE_HANDLES.map((handle) => (
      <span
        key={handle}
        data-testid={`handle-${handle}`}
        aria-hidden
        className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
        style={{ left: HANDLE_POSITION[handle].left, top: HANDLE_POSITION[handle].top, cursor: HANDLE_POSITION[handle].cursor }}
        onPointerDown={(event) => begin(event, slot, 'resize', handle)}
      >
        <span className="size-3 rounded-full border-2 border-selection bg-white" />
      </span>
    ))

  return (
    <div
      ref={sheetRef}
      data-testid="layout-sheet"
      className="relative aspect-[1844/1240] w-full touch-none overflow-visible bg-white shadow-sm ring-1 ring-line [container-type:inline-size]"
      onPointerMove={move}
      onPointerUp={(event) => end(event, false)}
      onPointerCancel={(event) => end(event, true)}
      onLostPointerCapture={(event) => end(event, false)}
    >
      <div className="absolute inset-0 overflow-hidden">
        {templateUrl ? (
          <img src={templateUrl} alt={LAYOUT_COPY.templateAlt(LAYOUT_COPY.modes[mode])} className="h-full w-full select-none" draggable={false} />
        ) : (
          // No template: the montage uses a plain white sheet (PRD §6.1), so the editor shows it too.
          <div className="flex h-full w-full items-end justify-center bg-white p-4" data-testid="layout-white-sheet">
            <p className="text-sm text-ink-soft">{LAYOUT_COPY.noTemplate(LAYOUT_COPY.modes[mode])}</p>
          </div>
        )}
        {/* Print margins: 22 and 20 px inside the extent (DESIGN §6). */}
        <div
          aria-hidden
          className="pointer-events-none absolute border border-dashed border-ink-soft/40"
          style={{
            left: `${(PRINT_MARGIN.x / SHEET.width) * 100}%`,
            right: `${(PRINT_MARGIN.x / SHEET.width) * 100}%`,
            top: `${(PRINT_MARGIN.y / SHEET.height) * 100}%`,
            bottom: `${(PRINT_MARGIN.y / SHEET.height) * 100}%`,
          }}
        />
        {/* Cut line, an on-screen guide only (DESIGN §6): a solid white 2 px line with a 1 px dark outline, so it
            shows on dark and light templates. Solid and untransformed, so it stays crisp at any size or zoom. A white border and
            background: the background fills the pixel the border can lose at 125% display scale, and high-contrast mode,
            which repaints backgrounds and drops shadows, still draws the border in its text color. */}
        {crossing ? (
          <div data-testid="cut-line" className="pointer-events-none absolute inset-x-0 -mt-0.5 h-1" style={{ top: `${(CUT_LINE_Y / SHEET.height) * 100}%` }}>
            <span data-testid="cut-line-stroke" className="absolute inset-x-0 top-px h-0.5 border-t-2 border-white bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.8)]" />
            <span className="absolute right-2 bottom-full mb-px rounded bg-black/75 px-1.5 text-[11px] leading-4 font-medium text-white">
              {LAYOUT_COPY.cutLine}
            </span>
          </div>
        ) : null}
      </div>

      {/* The fixed gray boxes (DESIGN §6): every photo is clipped to its box, whatever its card does. */}
      {boxes.map((box) => {
        const selected = box.id === selectedId
        return (
          <div
            key={box.id}
            ref={(element) => {
              if (element) registry.cards.set(box.id, element)
              else registry.cards.delete(box.id)
            }}
            role="button"
            tabIndex={0}
            aria-label={LAYOUT_COPY.itemLabel(box.id)}
            aria-pressed={selected}
            data-testid={`fixed-box-${boxSlotId(box.id)}`}
            className={cn(
              'absolute cursor-move border-[3px] outline-none select-none',
              // Light gray with a solid edge while the boxes are being edited, so it shows on any template.
              selected ? 'z-30 border-solid border-selection' : editingBoxes ? 'z-20 border-solid border-white/80' : 'z-0 border-dashed border-ink-soft/55',
            )}
            data-fixed-box
            style={{ ...slotStyle(box), backgroundColor: editingBoxes ? 'rgb(214 211 209 / 0.72)' : 'rgb(120 113 108 / 0.28)', borderRadius: boxRadius(box.radius) }}
            onPointerDown={(event) => begin(event, box, 'move')}
            onFocus={() => onSelect(box.id)}
          >
            {selected ? resizeHandles(box) : null}
          </div>
        )
      })}

      {slots.map((slot) => {
        const selected = slot.id === selectedId
        const color = photoColor(slot.photo)
        const label = LAYOUT_COPY.slotLabel(slot.id)
        return (
          <div
            key={slot.id}
            ref={(element) => {
              if (element) registry.cards.set(slot.id, element)
              else registry.cards.delete(slot.id)
            }}
            role="button"
            tabIndex={0}
            aria-label={LAYOUT_COPY.cardLabel(label, slot.photo)}
            aria-pressed={selected}
            data-testid={`slot-card-${slot.id}`}
            data-photo={slot.photo ?? 'none'}
            className={cn(
              'absolute cursor-move outline-none select-none',
              selected ? 'z-20 outline-2 outline-offset-0 outline-dashed outline-selection' : 'z-10 outline-1 outline-ink/30 outline-solid',
              // Editing the gray boxes: the cards fade and let the pointer through to the boxes.
              editingBoxes && 'pointer-events-none opacity-35',
            )}
            style={{ ...slotStyle(slot), backgroundColor: `color-mix(in srgb, ${color.fill} 82%, transparent)` }}
            onPointerDown={(event) => begin(event, slot, 'move')}
            onFocus={() => onSelect(slot.id)}
          >
            {/* The number always stands upright, whatever the card's angle (client, 2026-11-28): the camera is vertical, so the person is too. */}
            <span
              aria-hidden
              data-testid={`slot-number-${slot.id}`}
              data-slot-number
              className="pointer-events-none absolute inset-0 flex items-center justify-center font-semibold"
              style={{ color: selected ? 'var(--selection)' : color.ink, fontSize: '7cqw', lineHeight: 1, transform: `rotate(${-slot.angle}deg)` }}
            >
              {slot.photo ?? '–'}
            </span>
            {selected ? (
              <>
                {resizeHandles(slot)}
                {/* Rotation handle: outside the bottom center, tied to the card by a dashed rod. */}
                <span aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 h-[calc(50%+28px)] -translate-x-1/2 border-l-2 border-dashed border-selection" />
                <span
                  data-testid="handle-rotate"
                  aria-label={LAYOUT_COPY.rotate}
                  className="absolute left-1/2 flex size-7 cursor-grab items-center justify-center"
                  style={{ top: 'calc(100% + 28px)', transform: 'translate(-50%, -50%)' }}
                  onPointerDown={(event) => begin(event, slot, 'rotate')}
                >
                  <span className="size-3.5 rounded-full border-2 border-selection bg-white" />
                </span>
              </>
            ) : null}
          </div>
        )
      })}
      {/* Alignment guides (pink lines), drawn during a gesture by `paintGuides`. */}
      <div ref={guidesRef} aria-hidden data-testid="alignment-guides" className="pointer-events-none absolute inset-0 z-40" />
    </div>
  )
}
