import type { EventSession, PrintFailureReason, RoundPhase, SessionPreview, SessionState, Timer } from '@shared/ipc'
import { clampFraming, isDefaultFraming, roundSize, roundSlots, type Framing, type GuideBox, type PhotoIndex, type Slot } from '@shared/layout'
import { stepCopies } from '@shared/round'
import type { SheetInput, SheetOutput } from '../compose/renderSheet'
import type { SavedMontage } from './saveMontage'
import { ticketFor, type Printer, type PrintTicketTimings } from '../print'

/**
 * The event and its round, in main's memory (DESIGN §2, §9). Captures stay in memory until `Imprimir`. If the process dies before that, the
 * round is lost, by design (PRD §4.10).
 */

export type OpenEvent = {
  name: string
  /** `Desktop\<name>`, already created. */
  folder: string
  slots: readonly Slot[]
  template: Uint8Array | null
  /** The template's dark boxes in seed order, or `null` to use the seed boxes (DESIGN §6). */
  boxes: readonly GuideBox[] | null
}

export type SessionDeps = {
  render: (input: SheetInput, output: SheetOutput) => Promise<Uint8Array>
  saveMontage: (folder: string, jpeg: Uint8Array, originals: readonly (readonly [PhotoIndex, Uint8Array])[], signal: AbortSignal) => Promise<SavedMontage>
  onSaved: (folder: string, saved: SavedMontage, input: SheetInput, signal: AbortSignal) => void
  printer: Printer
  onEventClosed: () => void
  onChange: (state: SessionState) => void
  /** Reports a preview that could not be composed; the round keeps going. */
  onError?: (error: unknown) => void
}

export type Session = {
  state: () => SessionState
  preview: () => SessionPreview
  /** One capture of the round, or `null` when it is not taken (or no event is open). */
  photo: (index: PhotoIndex) => Uint8Array | null
  isOpen: () => boolean
  /** The open event (folder), for the gallery. */
  openEvent: () => OpenEvent | null
  start: (event: OpenEvent) => SessionState
  end: () => SessionState
  addPhoto: (index: PhotoIndex, jpeg: Uint8Array) => SessionState
  discardLastPhoto: () => SessionState
  setTimer: (timer: Timer) => SessionState
  adjustCopies: (delta: 1 | -1) => SessionState
  /** RF09: frames one filled slot; refused once the montage is saved or while printing. */
  setFraming: (slotId: string, framing: Framing) => SessionState
  cancel: () => SessionState
  print: () => Promise<SessionState>
  reprint: () => Promise<SessionState>
  newRound: () => SessionState
  /** Resolves when every preview scheduled so far is composed. For tests and orderly shutdown. */
  settled: () => Promise<void>
}

type Round = {
  photos: Map<PhotoIndex, Uint8Array>
  /** Framing per slot id; each slot has its own, even when two slots share a capture (RF09). */
  framings: Map<string, Framing>
  phase: RoundPhase
  /** Montage already written for this round, kept across a failed send (RF13). */
  saved: { fileName: string; path: string } | null
}

const freshRound = (): Round => ({ photos: new Map(), framings: new Map(), phase: { kind: 'capturing' }, saved: null })

export function createSession(deps: SessionDeps): Session {
  let lifetime = new AbortController()
  let event: OpenEvent | null = null
  let round = freshRound()
  let timer: Timer = 0
  let copies = 1
  let preview: SessionPreview = { revision: 0, jpeg: null }
  /** Identifies the event and round a preview job belongs to; a stale job is dropped. */
  let generation = 0
  let queue: Promise<void> = Promise.resolve()
  /** Generation of a preview job queued but not started yet; another request just reuses it. */
  let pendingFor: number | null = null

  const state = (): SessionState => {
    if (!event) return { kind: 'idle' }
    const open: EventSession = {
      kind: 'event',
      name: event.name,
        timer,
      copies,
      taken: round.photos.size,
      previewRevision: preview.revision,
      slots: [...event.slots],
      boxes: event.boxes ? [...event.boxes] : null,
      framings: Object.fromEntries(round.framings),
      phase: round.phase,
    }
    return open
  }

  const notify = () => {
    const current = state()
    deps.onChange(current)
    return current
  }

  const sheetInput = (open: OpenEvent, current: Round): SheetInput => ({
    template: open.template,
    slots: open.slots,
    photos: Object.fromEntries(current.photos),
    framings: Object.fromEntries(current.framings),
    boxes: open.boxes,
  })

  /**
   * Composes the preview of the current round after the jobs already queued. The input is read when
   * the job starts, so a burst of framing changes during a drag costs one composition, not one each.
   */
  const schedulePreview = () => {
    if (!event || pendingFor === generation) return
    const job = generation
    pendingFor = job
    queue = queue
      .then(async () => {
        if (pendingFor === job) pendingFor = null
        if (job !== generation || !event) return
        const jpeg = await deps.render(sheetInput(event, round), { kind: 'preview' })
        if (job !== generation) return
        preview = { revision: preview.revision + 1, jpeg }
        notify()
      })
      .catch((error: unknown) => deps.onError?.(error))
  }

  const resetRound = () => {
    generation++
    round = freshRound()
    schedulePreview()
  }

  const fail = (current: Round, reason: PrintFailureReason, detail: string): void => {
    current.phase = { kind: 'print-failed', reason, detail, fileName: current.saved?.fileName ?? null }
  }

  /** Sends the saved montage; leaves the captured round at `printed` or `print-failed`. */
  const send = async (quantity: number, current: Round, saved: { fileName: string; path: string }, timings?: PrintTicketTimings) => {
    // The montage is on disk; from here the job is in the printer's hands (DESIGN §10, §14).
    current.phase = { kind: 'printing', step: 'sending' }
    notify()
    try {
      const result = await deps.printer.print(ticketFor(saved.path, quantity, timings))
      if (round !== current) return
      if (result.ok) current.phase = { kind: 'printed', fileName: saved.fileName }
      else fail(current, result.reason, result.detail)
    } catch (error) {
      if (round !== current) return
      fail(current, 'failed', error instanceof Error ? error.message : String(error))
    }
  }

  return {
    state,
    preview: () => preview,
    photo: (index) => (event ? (round.photos.get(index) ?? null) : null),
    isOpen: () => event !== null,
    openEvent: () => event,

    start: (next) => {
      if (event) deps.onEventClosed()
      lifetime.abort()
      lifetime = new AbortController()
      event = { ...next, slots: roundSlots(next.slots) }
      copies = 1
      preview = { revision: preview.revision, jpeg: null }
      resetRound()
      return notify()
    },

    end: () => {
      lifetime.abort()
      deps.onEventClosed()
      event = null
      generation++
      round = freshRound()
      preview = { revision: preview.revision, jpeg: null }
      return notify()
    },

    addPhoto: (index, jpeg) => {
      // Only the next photo of a round still capturing: a double tap or a late shutter adds nothing (RF06).
      if (!event || round.phase.kind !== 'capturing' || index !== round.photos.size + 1) return state()
      round.photos.set(index, jpeg)
      if (round.photos.size === roundSize(event.slots)) round.phase = { kind: 'review' }
      schedulePreview()
      return notify()
    },

    discardLastPhoto: () => {
      if (!event || round.phase.kind !== 'capturing' || round.photos.size === 0) return state()
      const removed = round.photos.size as PhotoIndex
      round.photos.delete(removed)
      for (const slot of event.slots) {
        if (slot.photo === removed) round.framings.delete(slot.id)
      }
      schedulePreview()
      return notify()
    },

    setTimer: (next) => {
      if (!event) return state()
      timer = next
      return notify()
    },

    adjustCopies: (delta) => {
      if (!event || round.phase.kind === 'printing') return state()
      copies = stepCopies(copies, delta)
      return notify()
    },

    setFraming: (slotId, framing) => {
      const slot = event?.slots.find((candidate) => candidate.id === slotId)
      const phase = round.phase.kind
      if (!event || !slot || slot.photo === null || !round.photos.has(slot.photo)) return state()
      if (round.saved || (phase !== 'capturing' && phase !== 'review' && phase !== 'print-failed')) return state()
      const next = clampFraming(framing)
      if (isDefaultFraming(next)) round.framings.delete(slotId)
      else round.framings.set(slotId, next)
      schedulePreview()
      return notify()
    },

    cancel: () => {
      if (!event || round.phase.kind === 'printing') return state()
      copies = 1
      resetRound()
      return notify()
    },

    print: async () => {
      const open = event
      if (!open || (round.phase.kind !== 'review' && round.phase.kind !== 'print-failed')) return state()
      const current = round
      const quantity = copies
      let timings: PrintTicketTimings | undefined
      if (!current.saved) {
        current.phase = { kind: 'printing', step: 'saving' }
        notify()
        try {
          const input = sheetInput(open, current)
          const renderStart = Date.now()
          const jpeg = await deps.render(input, { kind: 'montage' })
          const renderMs = Date.now() - renderStart
          if (round !== current) return state()
          const originals = [...current.photos.entries()].sort(([a], [b]) => a - b)
          const saveStart = Date.now()
          const saved = await deps.saveMontage(open.folder, jpeg, originals, lifetime.signal)
          const saveMs = Date.now() - saveStart
          if (round !== current) return state()
          current.saved = saved
          timings = { renderMs, saveMs }
          deps.onSaved(open.folder, saved, input, lifetime.signal)
        } catch (error) {
          if (round !== current) return state()
          fail(current, 'save-failed', error instanceof Error ? error.message : String(error))
          return notify()
        }
      }
      if (round !== current) return state()
      await send(quantity, current, current.saved, timings)
      return round === current ? notify() : state()
    },

    reprint: async () => {
      const open = event
      const current = round
      if (!open || current.phase.kind !== 'printed' || !current.saved) return state()
      await send(copies, current, current.saved)
      return round === current ? notify() : state()
    },

    newRound: () => {
      if (!event || round.phase.kind !== 'printed') return state()
      copies = 1
      resetRound()
      return notify()
    },

    settled: () => queue,
  }
}
