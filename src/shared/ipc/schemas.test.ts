import { describe, expect, it } from 'vitest'
import { TWO_STRIPS_SEED } from '../layout'
import {
  EVENT_CONTRACT,
  INVOKE_CONTRACT,
  IPC_CHANNELS,
  SEND_CONTRACT,
  appGetVersionInputSchema,
  appVersionSchema,
  cameraStatusSchema,
  displayStateSchema,
  printerStatusSchema,
  roundPhaseSchema,
  tvOpenResultSchema,
  sessionPhotoSchema,
  sessionStateSchema,
  setFramingInputSchema,
  slotSchema,
} from './index'

const tv = { id: 2, primary: false, x: 1920, y: 0, width: 1080, height: 1920 }

describe('IPC contract', () => {
  it('keeps channel names stable and namespaced', () => {
    expect(IPC_CHANNELS.appGetVersion).toBe('app:get-version')
    for (const name of Object.values(IPC_CHANNELS)) {
      expect(name).toMatch(/^[a-z]+:[a-z]+(?:-[a-z]+)*$/)
    }
  })

  it('gives every channel exactly one contract: invoke, send or event', () => {
    const contracted = [...Object.keys(INVOKE_CONTRACT), ...Object.keys(SEND_CONTRACT), ...Object.keys(EVENT_CONTRACT)]
    expect(contracted.sort()).toEqual(Object.values(IPC_CHANNELS).sort())
    expect(new Set(contracted).size).toBe(contracted.length)
  })

  it('app:get-version takes no input', () => {
    expect(appGetVersionInputSchema.safeParse(undefined).success).toBe(true)
    expect(appGetVersionInputSchema.safeParse({}).success).toBe(false)
  })

  it('app:get-version accepts a valid payload and rejects malformed ones', () => {
    expect(appVersionSchema.parse({ version: '0.1.0', e2e: false })).toEqual({ version: '0.1.0', e2e: false })
    expect(appVersionSchema.safeParse({ version: '1.2.3-beta.1', e2e: true }).success).toBe(true)
    expect(appVersionSchema.safeParse({ version: '', e2e: false }).success).toBe(false)
    expect(appVersionSchema.safeParse({ version: 'latest', e2e: false }).success).toBe(false)
    expect(appVersionSchema.safeParse({ version: '0.1.0' }).success).toBe(false)
    expect(appVersionSchema.safeParse({ version: '0.1.0', e2e: false, extra: 1 }).success).toBe(false)
  })

  it('display state carries the TV choice and the TV window state', () => {
    const state = { guest: { kind: 'portrait', display: tv }, tv: { kind: 'open', display: tv } }
    expect(displayStateSchema.parse(state)).toEqual(state)
    expect(displayStateSchema.safeParse({ guest: { kind: 'missing' }, tv: { kind: 'detached', reason: 'missing' } }).success).toBe(true)
    expect(displayStateSchema.safeParse({ guest: { kind: 'missing', display: tv }, tv: { kind: 'closed' } }).success).toBe(false)
    expect(displayStateSchema.safeParse({ guest: { kind: 'portrait', display: { ...tv, width: 0 } }, tv: { kind: 'closed' } }).success).toBe(false)
    expect(displayStateSchema.safeParse({ guest: { kind: 'missing' }, tv: { kind: 'detached', reason: 'gone' } }).success).toBe(false)
  })

  it('tv:open says why it could not open', () => {
    const state = { guest: { kind: 'missing' }, tv: { kind: 'closed' } }
    expect(tvOpenResultSchema.safeParse({ ok: false, reason: 'missing', state }).success).toBe(true)
    expect(tvOpenResultSchema.safeParse({ ok: true, reason: 'missing', state }).success).toBe(false)
  })

  it('camera status accepts each state and rejects unknown reasons or bad sizes', () => {
    expect(cameraStatusSchema.safeParse({ kind: 'idle' }).success).toBe(true)
    expect(cameraStatusSchema.safeParse({ kind: 'live', label: 'MX Brio', width: 3840, height: 2160 }).success).toBe(true)
    expect(cameraStatusSchema.safeParse({ kind: 'error', reason: 'permission-denied' }).success).toBe(true)
    expect(cameraStatusSchema.safeParse({ kind: 'error', reason: 'on-fire' }).success).toBe(false)
    expect(cameraStatusSchema.safeParse({ kind: 'live', label: 'x', width: 0, height: 0 }).success).toBe(true)
    expect(cameraStatusSchema.safeParse({ kind: 'live', label: 'x', width: -1, height: 1 }).success).toBe(false)
    expect(cameraStatusSchema.safeParse({ kind: 'live', label: 'x', width: 1.5, height: 1 }).success).toBe(false)
    expect(cameraStatusSchema.safeParse({ kind: 'live', label: 'x'.repeat(257), width: 1, height: 1 }).success).toBe(false)
  })
})

describe('event and round payloads', () => {
  const session = {
    kind: 'event' as const,
    name: 'Aniversário AJ',
    timer: 0 as const,
    copies: 1,
    taken: 0,
    previewRevision: 0,
    slots: [{ id: 'top-1', photo: 1 as const, left: 72, top: 70, width: 500, height: 281, angle: 270 }],
    framings: {},
    boxes: null,
    phase: { kind: 'capturing' as const },
  }

  it('carries the template boxes, or null for the seed boxes (DESIGN §6)', () => {
    const box = { id: 'top-1', rect: { left: 120, top: 43, width: 358, height: 534 }, radius: 31 }
    expect(sessionStateSchema.safeParse({ ...session, boxes: [box] }).success).toBe(true)
    expect(sessionStateSchema.safeParse({ ...session, boxes: [{ ...box, radius: -1 }] }).success).toBe(false)
    expect(sessionStateSchema.safeParse({ ...session, boxes: undefined }).success).toBe(false)
  })

  it('accepts a framing within zoom 1..3, pan -1..1 and rotation -180..180 (RF09)', () => {
    const framing = { zoom: 2, panX: -1, panY: 1, rotation: 45 }
    expect(sessionStateSchema.safeParse({ ...session, framings: { 'top-1': framing } }).success).toBe(true)
    expect(setFramingInputSchema.safeParse({ slotId: 'top-1', framing }).success).toBe(true)
    expect(setFramingInputSchema.safeParse({ slotId: 'top-1', framing: { ...framing, zoom: 0.5 } }).success).toBe(false)
    expect(setFramingInputSchema.safeParse({ slotId: 'top-1', framing: { ...framing, panX: 2 } }).success).toBe(false)
    expect(setFramingInputSchema.safeParse({ slotId: 'top-1', framing: { ...framing, rotation: 200 } }).success).toBe(false)
  })

  it('accepts an event session and rejects copies outside 1..10 or a fourth photo', () => {
    expect(sessionStateSchema.safeParse(session).success).toBe(true)
    expect(sessionStateSchema.safeParse({ ...session, copies: 11 }).success).toBe(false)
    expect(sessionStateSchema.safeParse({ ...session, copies: 0 }).success).toBe(false)
    expect(sessionStateSchema.safeParse({ ...session, taken: 4 }).success).toBe(false)
    expect(sessionStateSchema.safeParse({ ...session, timer: 3 }).success).toBe(false)
  })

  it('accepts a capture as a Uint8Array only, with a photo index 1 to 3', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff])
    expect(sessionPhotoSchema.safeParse({ index: 3, jpeg }).success).toBe(true)
    expect(sessionPhotoSchema.safeParse({ index: 4, jpeg }).success).toBe(false)
    expect(sessionPhotoSchema.safeParse({ index: 1, jpeg: [0xff] }).success).toBe(false)
    expect(sessionPhotoSchema.safeParse({ index: 1, jpeg: new Uint8Array() }).success).toBe(false)
  })

  it('rejects a slot smaller than 40×40', () => {
    expect(slotSchema.safeParse({ ...session.slots[0], width: 39 }).success).toBe(false)
  })

  it('printer status carries a detail only where the UI needs one', () => {
    expect(printerStatusSchema.safeParse({ kind: 'no-ribbon' }).success).toBe(true)
    expect(printerStatusSchema.safeParse({ kind: 'unknown', detail: 'helper did not answer' }).success).toBe(true)
    expect(printerStatusSchema.safeParse({ kind: 'unknown' }).success).toBe(false)
    expect(printerStatusSchema.safeParse({ kind: 'jammed' }).success).toBe(false)
  })

  it('a failed print keeps the saved file name and says why', () => {
    expect(roundPhaseSchema.safeParse({ kind: 'print-failed', reason: 'unreported', detail: 'x', fileName: '21-45-08.jpg' }).success).toBe(true)
    expect(roundPhaseSchema.safeParse({ kind: 'print-failed', reason: 'jam', detail: 'x', fileName: null }).success).toBe(false)
  })

  it('has printer:status and printer:status-changed in the contract', () => {
    expect(INVOKE_CONTRACT[IPC_CHANNELS.printerStatus].output).toBe(printerStatusSchema)
    expect(EVENT_CONTRACT[IPC_CHANNELS.printerStatusChanged]).toBe(printerStatusSchema)
  })
})

describe('layout payloads (RF03)', () => {
  const save = INVOKE_CONTRACT[IPC_CHANNELS.layoutSave].input

  it('preserves hidden assignments and refuses saves with fewer than two distinct images', () => {
    const slots = TWO_STRIPS_SEED.map((slot) => ({ ...slot, hidden: slot.photo === 1 }))
    expect(save.parse({ slots })).toEqual({ slots })
    expect(save.safeParse({ slots: slots.filter((slot) => slot.photo !== 3) }).success).toBe(false)
  })

  it('accepts the slots, including a slot with no photo', () => {
    const slots = TWO_STRIPS_SEED.map((slot, i) => (i === 0 ? { ...slot, photo: null } : slot))
    expect(save.safeParse({ slots }).success).toBe(true)
  })

  it('rejects a slot under 40×40, a photo outside 1..3 and a mode', () => {
    const [slot] = TWO_STRIPS_SEED
    expect(save.safeParse({ slots: [{ ...slot, width: 39 }] }).success).toBe(false)
    expect(save.safeParse({ slots: [{ ...slot, photo: 4 }] }).success).toBe(false)
    expect(save.safeParse({ mode: 'one-strip', slots: [slot] }).success).toBe(false)
  })
})
