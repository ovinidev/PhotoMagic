import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { SHEET } from '@shared/constants'
import type { EventSession } from '@shared/ipc'
import {
  DEFAULT_FRAMING,
  moveFramingVertical,
  panFraming,
  pinchFraming,
  photoInBox,
  photoPlacement,
  photoPlacementCss,
  planSlot,
  rotateFraming,
  wheelZoomFactor,
  zoomFraming,
  type Framing,
  type GuideBox,
  type PhotoSlot,
  type Slot,
} from '@shared/layout'
import { LAYOUT_COPY } from '@renderer/features/layout'
import { Button } from '@renderer/shared/components/ui/button'
import { cn } from '@renderer/shared/utils/cn'
import { GLASS } from '@renderer/shared/utils/glass'
import { SESSION_COPY } from '../copy'
import { useFramingSender } from '../hooks/useFramingSender'
import { useRoundPhotos, type RoundPhoto } from '../hooks/useRoundPhotos'

type Point = { x: number; y: number }
export type FramingSurface = 'laptop' | 'tv'
type Gesture =
  | { kind: 'pan' | 'rotate'; slot: PhotoSlot; origin: Framing; start: Point; pointerId: number }
  | { kind: 'pinch'; slot: PhotoSlot; origin: Framing; start: readonly [Point, Point]; pointerIds: readonly [number, number] }

/** Framing is allowed on a filled slot until the montage is written (main refuses it after). */
export function canFrame(session: EventSession): boolean {
  const { phase } = session
  return phase.kind === 'capturing' || phase.kind === 'review' || (phase.kind === 'print-failed' && phase.fileName === null)
}

/** Slots whose photo is already taken in this round. */
function filledSlots(session: EventSession): Slot[] {
  return session.slots.filter((slot) => slot.photo !== null && slot.photo <= session.taken)
}

const sameFraming = (a: Framing | undefined, b: Framing | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.zoom === b.zoom && a.rotation === b.rotation && a.panX === b.panX && a.panY === b.panY)

const pct = (value: number, total: number) => `${(value / total) * 100}%`

/** A rounded corner of `radius` sheet px as a CSS radius, in percent of a `width × height` box. */
function cssRadius(radius: number, width: number, height: number): string | undefined {
  const r = Math.min(radius, width / 2, height / 2)
  return r > 0 ? `${pct(r, width)} / ${pct(r, height)}` : undefined
}

/** The slot's rounded corners as a CSS radius, in percent of the box so it scales with the preview. */
function cornerRadius(slot: Slot): string | undefined {
  return cssRadius(slot.radius ?? 0, slot.width, slot.height)
}

/**
 * The capture placed in one slot by the same plan the composer runs (`planSlot` then
 * `photoPlacement`), drawn inside a box the size of the slot, turned by its angle and clipped to its
 * rounded corners. Positioned in percent of the fixed `box` it sits in.
 */
function PlacedPhoto({ slot, box, photo, framing, testId }: { slot: PhotoSlot; box: GuideBox; photo: RoundPhoto; framing: Framing; testId: string }) {
  const css = photoPlacementCss(photoPlacement(planSlot(slot, photo, framing)), slot)
  return (
    <span
      className="absolute overflow-hidden"
      style={{
        left: pct(slot.left - box.rect.left, box.rect.width),
        top: pct(slot.top - box.rect.top, box.rect.height),
        width: pct(slot.width, box.rect.width),
        height: pct(slot.height, box.rect.height),
        transform: `rotate(${slot.angle}deg)`,
        borderRadius: cornerRadius(slot),
      }}
    >
      <img
        src={photo.url}
        alt=""
        draggable={false}
        data-testid={testId}
        className="absolute top-1/2 left-1/2 max-w-none select-none"
        style={{ width: css.width, height: css.height, transform: css.transform }}
      />
    </span>
  )
}

/**
 * One slot's photo as the montage draws it (DESIGN §6): exactly one photo per fixed gray box
 * (`photoInBox`), covering the whole box and clipped to its rounded corners, whatever the card's own
 * position and size. Drawn here so a drag follows the pointer without waiting for main.
 */
function BoxPhoto({ boxes, slot, index, photo, framing }: { boxes: readonly GuideBox[] | null; slot: Slot; index: number; photo: RoundPhoto; framing: Framing }) {
  const placed = photoInBox(slot, index, framing, boxes)
  if (!placed) return null
  const { box } = placed
  return (
    <span
      data-testid="framing-photo-mask"
      data-mask-for={slot.id}
      className="pointer-events-none absolute overflow-hidden"
      style={{
        left: pct(box.rect.left, SHEET.width),
        top: pct(box.rect.top, SHEET.height),
        width: pct(box.rect.width, SHEET.width),
        height: pct(box.rect.height, SHEET.height),
        borderRadius: cssRadius(box.radius, box.rect.width, box.rect.height),
      }}
    >
      <PlacedPhoto slot={placed.slot} box={box} photo={photo} framing={placed.framing} testId="framing-photo" />
    </span>
  )
}

/**
 * Round framing on the laptop (RF09, DESIGN §8), drawn over the montage preview. The slots stay
 * still: clicking a filled slot selects it, dragging moves the photo inside, the wheel zooms, and the
 * small ink handle at the bottom middle of the selected box turns the photo (snaps to 0° within 3°, Alt turns snap off).
 * The buttons do the same in steps. Each slot has its own framing, also when two share a capture.
 * Changes go to main, which recomposes the preview the TV shows. Returns the overlay (drawn over
 * the montage image) and the controls (under it), which share the selection.
 *
 * The TV print screen uses the same editor (`surface: 'tv'`) on its sheet preview, with touch-size
 * controls on glass: tap a photo, drag to move it, pinch to zoom and twist two fingers to turn it
 * (or the white handle and the buttons). Both windows send to main, so a change on one shows on the other.
 */
export function useFramingEditor(session: EventSession, surface: FramingSurface = 'laptop'): { overlay: ReactNode; controls: ReactNode } {
  const tv = surface === 'tv'
  const overlayRef = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  /** Where each pointer of the running gesture is now, in sheet px: a second finger turns a drag into a pinch. */
  const pointers = useRef(new Map<number, Point>())
  const send = useFramingSender()
  const photos = useRoundPhotos(session.taken)
  const [selected, setSelected] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, Framing>>({})
  const enabled = canFrame(session)
  const filled = enabled ? filledSlots(session) : []
  const selectedSlot = filled.find((slot) => slot.id === selected) ?? null

  // A new round (or a cancel) starts every slot at the default framing again.
  const fresh = session.taken === 0
  const [wasFresh, setWasFresh] = useState(fresh)
  if (fresh !== wasFresh) {
    setWasFresh(fresh)
    if (fresh) {
      setDrafts({})
      setSelected(null)
    }
  }

  // A draft only bridges the wait for main. Once main sends a new framing for a slot (this window's
  // own change coming back, or a change from the other window), that slot follows main again, unless
  // a drag on it is still running here.
  const seen = useRef(session.framings)
  useEffect(() => {
    const previous = seen.current
    seen.current = session.framings
    setDrafts((current) => {
      const active = gesture.current?.slot.id
      const kept = Object.fromEntries(
        Object.entries(current).filter(([slotId, draft]) => {
          if (slotId === active) return true
          const now = session.framings[slotId]
          return !(sameFraming(now, draft) || !sameFraming(now, previous[slotId]))
        }),
      )
      return Object.keys(kept).length === Object.keys(current).length ? current : kept
    })
  }, [session.framings])

  const framingOf = (slotId: string): Framing => drafts[slotId] ?? session.framings[slotId] ?? DEFAULT_FRAMING
  const apply = (slotId: string, framing: Framing, final = false) => {
    setDrafts((current) => ({ ...current, [slotId]: framing }))
    send(slotId, framing, { final })
  }

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  const wheelState = useRef({ filled, framingOf, apply })
  useEffect(() => {
    wheelState.current = { filled, framingOf, apply }
  })
  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) return
    const onWheel = (event: WheelEvent) => {
      // The rotate handle zooms its slot too, and never scrolls the page.
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-slot-id], [data-handle-for]')
      const slotId = target?.dataset.slotId ?? target?.dataset.handleFor
      const { filled: slots, framingOf: current, apply: change } = wheelState.current
      if (!slotId || !slots.some((slot) => slot.id === slotId)) return
      event.preventDefault()
      setSelected(slotId)
      change(slotId, zoomFraming(current(slotId), wheelZoomFactor(event.deltaY)))
    }
    overlay.addEventListener('wheel', onWheel, { passive: false })
    return () => overlay.removeEventListener('wheel', onWheel)
  }, [])

  const toSheet = (event: { clientX: number; clientY: number }): Point => {
    const rect = overlayRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return { x: 0, y: 0 }
    return { x: ((event.clientX - rect.left) / rect.width) * SHEET.width, y: ((event.clientY - rect.top) / rect.height) * SHEET.height }
  }

  const begin = (kind: 'pan' | 'rotate', slot: Slot) => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.stopPropagation()
    setSelected(slot.id)
    if (kind === 'rotate') {
      // The handle is no focus target: keep focus on its slot instead of dropping it to the page.
      event.preventDefault()
      overlayRef.current?.querySelector<HTMLElement>(`[data-slot-id="${slot.id}"]`)?.focus({ preventScroll: true })
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const point = toSheet(event)
    const running = gesture.current
    // A second finger on the same slot, on its photo or its handle: pinch to zoom, twist to turn, both move it.
    if (running && running.kind !== 'pinch' && running.slot.id === slot.id && running.pointerId !== event.pointerId) {
      const first = pointers.current.get(running.pointerId) ?? running.start
      pointers.current.set(event.pointerId, point)
      gesture.current = { kind: 'pinch', slot: running.slot, origin: framingOf(slot.id), start: [first, point], pointerIds: [running.pointerId, event.pointerId] }
      return
    }
    pointers.current.clear()
    pointers.current.set(event.pointerId, point)
    // Pan and turn on the slot the photo is planned on (its box), so a drag moves the photo 1:1.
    const index = session.slots.findIndex((each) => each.id === slot.id)
    const onBox = photoInBox(slot, index, DEFAULT_FRAMING, session.boxes)?.slot ?? slot
    gesture.current = { kind, slot: onBox, origin: framingOf(slot.id), start: point, pointerId: event.pointerId }
  }

  const move = (event: ReactPointerEvent<HTMLElement>) => {
    const active = gesture.current
    if (!active) return
    const point = toSheet(event)
    if (active.kind === 'pinch') {
      if (!active.pointerIds.includes(event.pointerId)) return
      pointers.current.set(event.pointerId, point)
      const [a, b] = active.pointerIds.map((id, at) => pointers.current.get(id) ?? active.start[at]!)
      apply(active.slot.id, pinchFraming(active.origin, active.slot, active.start, [a!, b!]))
      return
    }
    if (active.pointerId !== event.pointerId) return
    pointers.current.set(event.pointerId, point)
    const next =
      active.kind === 'pan'
        ? panFraming(active.origin, active.slot, { x: point.x - active.start.x, y: point.y - active.start.y })
        : rotateFraming(active.origin, active.slot, active.start, point, { alt: event.altKey })
    apply(active.slot.id, next)
  }

  const end = (event: ReactPointerEvent<HTMLElement>) => {
    const active = gesture.current
    if (!active) return
    if (active.kind === 'pinch' ? !active.pointerIds.includes(event.pointerId) : active.pointerId !== event.pointerId) return
    // Lifting one finger of a pinch ends it; the other finger does nothing until it lifts too.
    gesture.current = null
    pointers.current.clear()
    // The last framing of the gesture goes to main now, not after the throttle.
    apply(active.slot.id, framingOf(active.slot.id), true)
  }

  const current = selectedSlot ? framingOf(selectedSlot.id) : null
  const step = (change: (framing: Framing) => Framing) => {
    if (selectedSlot && current) apply(selectedSlot.id, change(current), true)
  }
  const moveVertical = (direction: -1 | 1) => {
    if (!selectedSlot || !current || selectedSlot.photo === null) return
    const placed = photoInBox(selectedSlot, session.slots.indexOf(selectedSlot), current, session.boxes)
    if (!placed) return
    const { zoom, panX, panY } = moveFramingVertical(placed.framing, placed.slot, direction, photos[selectedSlot.photo])
    apply(selectedSlot.id, { ...current, zoom, panX, panY }, true)
  }

  // Each tap area is the fixed box its photo is drawn in (DESIGN §6), not the card: the card can be
  // turned (2 tiras bottom cards stand at 270° over lying boxes) or moved, the photo never leaves the box.
  const areas = filled.flatMap((slot) => {
    const box = photoInBox(slot, session.slots.findIndex((each) => each.id === slot.id), DEFAULT_FRAMING, session.boxes)?.box
    return box ? [{ slot, box }] : []
  })
  const selectedArea = areas.find(({ slot }) => slot.id === selected)

  const overlay = (
      <div ref={overlayRef} data-testid="framing-overlay" data-close-hold-ignore="" className="absolute inset-0">
        {filled.map((slot) => {
          const photo = slot.photo === null ? undefined : photos[slot.photo]
          const index = session.slots.findIndex((each) => each.id === slot.id)
          return photo ? <BoxPhoto key={`photo-${slot.id}`} boxes={session.boxes} slot={slot} index={index} photo={photo} framing={framingOf(slot.id)} /> : null
        })}
        {areas.map(({ slot, box }) => {
          const isSelected = slot.id === selected
          const label = LAYOUT_COPY.slotLabel(slot.id)
          const radius = cssRadius(box.radius, box.rect.width, box.rect.height)
          return (
            <button
              key={slot.id}
              type="button"
              data-slot-id={slot.id}
              aria-label={SESSION_COPY.framing.slot(label)}
              aria-pressed={isSelected}
              onPointerDown={begin('pan', slot)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              className="group absolute cursor-move touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              style={{
                left: pct(box.rect.left, SHEET.width),
                top: pct(box.rect.top, SHEET.height),
                width: pct(box.rect.width, SHEET.width),
                height: pct(box.rect.height, SHEET.height),
                borderRadius: radius,
              }}
            >
              <span
                aria-hidden
                className={cn(
                  'pointer-events-none absolute inset-0',
                  tv
                    ? isSelected
                      ? 'border-4 border-white'
                      : 'border-2 border-white/60'
                    : isSelected
                      ? 'border-2 border-ink'
                      : 'border border-white/70 group-hover:border-ink/70',
                )}
                style={{ borderRadius: radius }}
              />
            </button>
          )
        })}
        {selectedArea ? (
          // Drawn after every tap area so nothing covers it, and inside the selected box (bottom
          // middle) so it never reaches a neighbor's box or leaves the sheet.
          <span
            aria-hidden
            className="pointer-events-none absolute"
            style={{
              left: pct(selectedArea.box.rect.left, SHEET.width),
              top: pct(selectedArea.box.rect.top, SHEET.height),
              width: pct(selectedArea.box.rect.width, SHEET.width),
              height: pct(selectedArea.box.rect.height, SHEET.height),
            }}
          >
            <span
              role="presentation"
              data-testid="framing-rotate-handle"
              data-handle-for={selectedArea.slot.id}
              onPointerDown={begin('rotate', selectedArea.slot)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              className={cn(
                'pointer-events-auto absolute left-1/2 -translate-x-1/2 cursor-grab touch-none rounded-full shadow',
                tv ? 'bottom-4 size-12 border-4 border-ink bg-white' : 'bottom-2 size-5 border-2 border-white bg-ink',
              )}
            />
          </span>
        ) : null}
      </div>
  )

  const readout =
    selectedSlot && current
      ? SESSION_COPY.framing.readout(LAYOUT_COPY.slotLabel(selectedSlot.id), current.zoom, current.rotation)
      : filled.length > 0
        ? tv
          ? SESSION_COPY.framing.tvHint
          : SESSION_COPY.framing.hint
        : SESSION_COPY.framing.empty
  const actions = [
    { label: SESSION_COPY.framing.zoomIn, icon: '+', run: () => step((framing) => zoomFraming(framing, 1.25)) },
    { label: SESSION_COPY.framing.zoomOut, icon: '−', run: () => step((framing) => zoomFraming(framing, 0.8)) },
    { label: SESSION_COPY.framing.moveUp, icon: '↑', run: () => moveVertical(-1) },
    { label: SESSION_COPY.framing.moveDown, icon: '↓', run: () => moveVertical(1) },
    { label: SESSION_COPY.framing.reset, icon: '⟲', run: () => step(() => DEFAULT_FRAMING) },
  ]

  if (tv) {
    const tvControls = enabled ? (
      <div data-testid="framing-controls" className="flex w-full flex-col items-center gap-5">
        <p data-testid="framing-readout" role="status" className="text-center text-3xl text-white/85 tabular-nums">
          {readout}
        </p>
        {current ? (
          <div className="flex items-center justify-center gap-6">
            {actions.map((action) => (
              <button
                key={action.label}
                type="button"
                aria-label={action.label}
                onClick={action.run}
                className={cn(
                  'flex size-24 cursor-pointer items-center justify-center rounded-full text-5xl leading-none text-white focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white active:bg-white/25',
                  GLASS,
                )}
              >
                <span aria-hidden>{action.icon}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    ) : null
    return { overlay: enabled ? overlay : null, controls: tvControls }
  }

  const controls = enabled ? (
    <div data-testid="framing-controls" className="flex flex-col gap-3">
      <p data-testid="framing-readout" role="status" className="text-sm text-ink-soft tabular-nums">
        {readout}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={!current} onClick={() => step((framing) => zoomFraming(framing, 1.25))}>
          {SESSION_COPY.framing.zoomIn}
        </Button>
        <Button variant="ghost" disabled={!current} onClick={() => step((framing) => zoomFraming(framing, 0.8))}>
          {SESSION_COPY.framing.zoomOut}
        </Button>
        <Button variant="ghost" disabled={!current} onClick={() => moveVertical(-1)}>
          {SESSION_COPY.framing.moveUp}
        </Button>
        <Button variant="ghost" disabled={!current} onClick={() => moveVertical(1)}>
          {SESSION_COPY.framing.moveDown}
        </Button>
        <Button variant="ghost" disabled={!current} onClick={() => step(() => DEFAULT_FRAMING)}>
          {SESSION_COPY.framing.reset}
        </Button>
      </div>
    </div>
  ) : null

  return { overlay, controls }
}

