import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { TWO_STRIPS_SEED, crossesCutLine, roundSize, type Slot } from '@shared/layout'
import { Button } from '@renderer/shared/components/ui/button'
import { cn } from '@renderer/shared/utils/cn'
import { LAYOUT_COPY } from '../copy'
import { useLayouts, type EditorData } from '../hooks/useLayouts'
import { useTemplatePreview } from '../hooks/useTemplatePreview'
import { boxSlotId, boxItemsOf, boxesOf, cardsOf, isBoxId, joinItems } from '../utils/boxes'
import { canRedo, canUndo, commit, redo, replaceSlot, sameSlots, startHistory, undo, type History } from '../utils/history'
import { createRegistry } from '../utils/livePaint'
import { SheetCanvas } from './SheetCanvas'
import { SlotTable } from './SlotTable'
import { ZoomableSheet } from './ZoomableSheet'

type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'event-open'

type Target = 'cards' | 'boxes'
const TARGETS: readonly Target[] = ['cards', 'boxes']

/** Writes what a change touched: the cards to `layout:save`, the fixed boxes to `boxes:save`. */
async function saveChange(after: readonly Slot[], dirty: { cards: boolean; boxes: boolean }): Promise<SaveState> {
  const saves: Promise<{ ok: true } | { ok: false; reason: 'event-open' | 'failed' }>[] = []
  if (dirty.cards) saves.push(window.fotomagica.layout.save({ slots: cardsOf(after) }))
  if (dirty.boxes) saves.push(window.fotomagica.layout.saveBoxes({ boxes: boxesOf(after) }))
  const results = await Promise.all(saves.map((save) => save.catch(() => ({ ok: false, reason: 'failed' } as const))))
  const failed = results.find((result) => !result.ok)
  if (!failed) {
    dirty.cards = false
    dirty.boxes = false
  }
  return !failed || failed.ok ? 'saved' : failed.reason === 'event-open' ? 'event-open' : 'error'
}

type Save = (before: readonly Slot[] | null, after: readonly Slot[]) => void

function EditorBody({ data, titleId, save, saveState }: { data: EditorData; titleId: string; save: Save; saveState: SaveState }) {
  const { layout, boxes } = data
  // Cards then fixed boxes (`box:<id>`) in one list, so one Undo covers both.
  const [history, setHistory] = useState<History>(() => startHistory(joinItems(layout, boxes.boxes)))
  const [selectedId, select] = useState<string | null>(() => layout[0]?.id ?? null)
  // The canvas and the panel register into it.
  const registry = useMemo(() => createRegistry(), [])
  const templateUrl = useTemplatePreview()
  const items = history.present
  const slots = cardsOf(items)
  const boxItems = boxItemsOf(items)
  const hidden = new Set(slots.filter((slot) => slot.hidden).map((slot) => slot.id))
  const visible = (item: Slot) => !hidden.has(boxSlotId(item.id))
  const target: Target = selectedId !== null && isBoxId(selectedId) ? 'boxes' : 'cards'

  /** Applies a history change and writes it once (DESIGN §7). */
  const apply = useCallback(
    (change: (history: History) => History) => {
      const after = change(history)
      if (after === history) return
      setHistory(after)
      save(history.present, after.present)
    },
    [history, save],
  )

  const commitSlot = useCallback((slot: Slot) => apply((h) => commit(h, replaceSlot(h.present, slot))), [apply])

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, outside the number fields (they keep their own text undo).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) return
      const key = event.key.toLowerCase()
      if (key === 'z' && !event.shiftKey) apply(undo)
      else if ((key === 'z' && event.shiftKey) || key === 'y') apply(redo)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [apply])

  const crossing = items.filter((slot) => visible(slot) && crossesCutLine(slot)).map((slot) => LAYOUT_COPY.itemLabel(slot.id))
  const pickTarget = (next: Target) => {
    const first = (next === 'boxes' ? boxItems : slots).find(visible)
    if (first && next !== target) select(first.id)
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-bg-raised px-5 py-2.5">
        <div className="mr-auto">
          <h1 id={titleId} className="font-display text-2xl text-ink">
            {LAYOUT_COPY.title}
          </h1>
          <p className="text-xs text-ink-soft">{LAYOUT_COPY.subtitle}</p>
        </div>
        <div role="radiogroup" aria-label={LAYOUT_COPY.editTarget} className="flex rounded-[var(--radius-field)] border border-line bg-bg p-0.5">
          {TARGETS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={target === option}
              onClick={() => pickTarget(option)}
              className={cn(
                'h-7 min-w-16 cursor-pointer rounded-[8px] px-3 text-[13px] font-semibold',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                target === option ? 'bg-primary text-primary-ink' : 'text-ink-soft hover:bg-bg-raised hover:text-ink',
              )}
            >
              {LAYOUT_COPY.targets[option]}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" disabled={!canUndo(history)} onClick={() => apply(undo)}>
            {LAYOUT_COPY.undo}
          </Button>
          <Button variant="ghost" size="sm" disabled={!canRedo(history)} onClick={() => apply(redo)}>
            {LAYOUT_COPY.redo}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => apply((h) => commit(h, joinItems(TWO_STRIPS_SEED, boxes.defaults)))}>
            {LAYOUT_COPY.reset}
          </Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[400px_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-3 p-3">
        <aside className="flex min-h-0 flex-col gap-2 overflow-auto">
          <div className="panel px-1.5 pt-2.5 pb-1.5">
            <h2 className="eyebrow px-1.5">{LAYOUT_COPY.cardsHeading} · {LAYOUT_COPY.roundCount(roundSize(slots))}</h2>
            <SlotTable slots={slots} selectedId={selectedId} registry={registry} onSelect={select} onCommit={commitSlot} />
          </div>
          <div className="panel px-1.5 pt-2.5 pb-1.5">
            <h2 className="eyebrow px-1.5">{LAYOUT_COPY.boxesHeading}</h2>
            <p className="mt-0.5 px-1.5 text-xs text-ink-soft">{LAYOUT_COPY.boxesHint}</p>
            <SlotTable cards={slots} variant="boxes" slots={boxItems} selectedId={selectedId} registry={registry} onSelect={select} onCommit={commitSlot} />
          </div>
          <p
            role="status"
            data-testid="layout-save-state"
            className={cn('min-h-5 px-2 text-xs', saveState === 'error' || saveState === 'event-open' ? 'text-danger' : 'text-ink-soft')}
          >
            {saveState === 'saving'
              ? LAYOUT_COPY.saving
              : saveState === 'saved'
                ? LAYOUT_COPY.saved
                : saveState === 'error'
                  ? LAYOUT_COPY.saveError
                  : saveState === 'event-open'
                    ? LAYOUT_COPY.eventOpen
                    : ''}
          </p>
        </aside>
        <section className="flex min-h-0 min-w-0 flex-col gap-2">
          <ZoomableSheet>
            <SheetCanvas
              slots={slots.filter(visible)}
              boxes={boxItems.filter(visible)}
              selectedId={selectedId}
              templateUrl={templateUrl}
              registry={registry}
              onSelect={select}
              onCommit={commitSlot}
            />
          </ZoomableSheet>
          {crossing.length > 0 ? (
            <p role="alert" data-testid="cut-warning" className="mx-auto text-sm text-danger">
              {LAYOUT_COPY.cutWarning(crossing)}
            </p>
          ) : null}
        </section>
      </div>
    </>
  )
}

/**
 * Slot editor (PRD §6.2, RF03; DESIGN §7), a full-window dialog over the create-event screen, like the
 * current app's Custom Layout dialog. Every committed change is saved, so `Concluir` only closes.
 */
export function LayoutEditor({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const layouts = useLayouts()
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const pending = useRef<Promise<SaveState> | null>(null)
  const latest = useRef<readonly Slot[]>([])
  const closing = useRef(false)
  const dirty = useRef({ cards: false, boxes: false })

  const save = useCallback<Save>((before, after) => {
    latest.current = after
    setSaveState('saving')
    const job = (pending.current ?? Promise.resolve())
      .then(() => {
        if (before) {
          dirty.current.cards ||= !sameSlots(cardsOf(before), cardsOf(after))
          dirty.current.boxes ||= !sameSlots(boxItemsOf(before), boxItemsOf(after))
        }
        return saveChange(after, dirty.current)
      })
      .catch((): SaveState => 'error')
    pending.current = job
    void job.then((result) => {
      if (pending.current === job) setSaveState(result)
    })
  }, [])

  const close = useCallback(async () => {
    if (closing.current) return
    closing.current = true
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    const job = pending.current
    if (!job || ((await job) === 'saved' && job === pending.current)) onClose()
    closing.current = false
  }, [onClose])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex flex-col bg-bg text-ink">
      {layouts.status === 'ready' ? (
        <EditorBody save={save} saveState={saveState} data={layouts.value} titleId={titleId} />
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <h1 id={titleId} className="sr-only">
            {LAYOUT_COPY.title}
          </h1>
          <p className={cn('text-sm', layouts.status === 'error' ? 'text-danger' : 'text-ink-soft')} role={layouts.status === 'error' ? 'alert' : undefined}>
            {layouts.status === 'error' ? LAYOUT_COPY.loadError : LAYOUT_COPY.loading}
          </p>
        </div>
      )}
      <footer className="flex justify-end gap-3 border-t border-line bg-bg-raised px-5 py-2">
        {saveState === 'error' || saveState === 'event-open' ? (
          <>
            <Button size="sm" variant="ghost" onClick={onClose}>Fechar sem salvar</Button>
            <Button size="sm" onClick={() => save(null, latest.current)}>Tentar novamente</Button>
          </>
        ) : null}
        <Button size="sm" onClick={() => void close()}>
          {LAYOUT_COPY.done}
        </Button>
      </footer>
    </div>
  )
}
