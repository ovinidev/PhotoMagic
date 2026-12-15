import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { EventSession } from '@shared/ipc'
import { SHEET } from '@shared/constants'
import { TWO_STRIPS_SEED, guideBoxes, type Rect } from '@shared/layout'
import { eventState, stubBridge } from '@renderer/test/bridge'
import { useFramingEditor, type FramingSurface } from './FramingEditor'

/** An overlay child's rectangle in sheet px, read back from its percent position. */
function sheetRect(node: HTMLElement): Rect {
  const at = (value: string, total: number) => (parseFloat(value) / 100) * total
  return { left: at(node.style.left, SHEET.width), top: at(node.style.top, SHEET.height), width: at(node.style.width, SHEET.width), height: at(node.style.height, SHEET.height) }
}

const overlaps = (a: Rect, b: Rect) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height

function Harness({ session, surface }: { session: EventSession; surface?: FramingSurface }) {
  const { overlay, controls } = useFramingEditor(session, surface)
  return (
    <div>
      {overlay}
      {controls}
    </div>
  )
}

describe('useFramingEditor (RF09)', () => {
  it.each(['tv', 'laptop'] as const)('moves Baixo 2 vertically from 1× on the %s', async (surface) => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    const { api } = stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    render(<Harness surface={surface} session={eventState({ taken: 2, slots: [...TWO_STRIPS_SEED], phase: { kind: 'review' } })} />)
    await screen.findAllByTestId('framing-photo')
    const photo = document.querySelector<HTMLElement>('[data-mask-for="bottom-2"] [data-testid="framing-photo"]')!
    const up = () => userEvent.click(screen.getByRole('button', { name: 'Mover para cima' }))
    const down = () => userEvent.click(screen.getByRole('button', { name: 'Mover para baixo' }))
    const center = () => photo.style.transform.match(/translate\((-?[\d.]+)%, (-?[\d.]+)%\) rotate/)!.slice(1).map(Number)

    for (const move of [up, down]) {
      await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Baixo 2' }))
      expect(screen.getByTestId('framing-readout')).toHaveTextContent('Baixo 2: zoom 1× · giro 0°')
      const [x, y] = center()
      await move()
      // The box is turned 270°, so local X moves on sheet Y and local Y moves on sheet X.
      expect(center()[1]).toBeCloseTo(y!, 0)
      if (move === up) expect(center()[0]).toBeGreaterThan(x! + 1)
      else expect(center()[0]).toBeLessThan(x! - 1)
      expect(api.session.setFraming).toHaveBeenLastCalledWith(expect.objectContaining({ slotId: 'bottom-2' }))
      await userEvent.click(screen.getByRole('button', { name: 'Restaurar enquadramento' }))
    }
    vi.unstubAllGlobals()
  })

  it('offers only the slots whose photo is taken, and frames the selected one only', async () => {
    const { api } = stubBridge()
    render(<Harness session={eventState({ taken: 1 })} />)
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Clique numa foto da montagem')
    expect(screen.getByRole('button', { name: 'Aproximar' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Baixo 1' }))
    expect(screen.getByRole('button', { name: 'Enquadrar Baixo 1' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: 0, rotation: 0 } })
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Baixo 1: zoom 1,25× · giro 0°')

    await userEvent.click(screen.getByRole('button', { name: 'Mover para cima' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: expect.any(Number), rotation: 0 } })
    expect(api.session.setFraming.mock.lastCall?.[0].framing.panY).toBeGreaterThan(0)
    expect(api.session.setFraming.mock.calls.every(([input]) => input.slotId === 'bottom-1')).toBe(true)
  })

  it('frames each photo on the TV too, with touch-size buttons only once a photo is picked', async () => {
    const { api } = stubBridge()
    render(<Harness surface="tv" session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Toque numa foto para ajustar')
    expect(screen.queryByRole('button', { name: 'Aproximar' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Baixo 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: 0, rotation: 0 } })
    await userEvent.click(screen.getByRole('button', { name: 'Mover para baixo' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: expect.any(Number), rotation: 0 } })
    expect(api.session.setFraming.mock.lastCall?.[0].framing.panY).toBeLessThan(0)
    expect(screen.getByTestId('framing-rotate-handle')).toBeInTheDocument()
  })

  it('zooms a photo with a two-finger pinch on the TV', () => {
    const { api } = stubBridge()
    render(<Harness surface="tv" session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    // The overlay as wide as the sheet, so a screen px is a sheet px.
    vi.spyOn(screen.getByTestId('framing-overlay'), 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1844, height: 1240 } as DOMRect)
    const photo = screen.getByRole('button', { name: 'Enquadrar Baixo 1' })
    const at = (pointerId: number, x: number) => ({ pointerId, button: 0, clientX: x, clientY: 900 })
    fireEvent.pointerDown(photo, at(1, 300))
    fireEvent.pointerDown(photo, at(2, 400))
    fireEvent.pointerMove(photo, at(1, 250))
    fireEvent.pointerMove(photo, at(2, 450))
    fireEvent.pointerUp(photo, at(2, 450))
    // The local draft follows the fingers at once; sends to main are throttled (DESIGN §8).
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Baixo 1: zoom 2× · giro 0°')
    expect(api.session.setFraming).toHaveBeenCalledWith(expect.objectContaining({ slotId: 'bottom-1' }))
  })

  it('follows main when the other window changes a photo it framed here', async () => {
    stubBridge()
    const session = eventState({ taken: 3, phase: { kind: 'review' } })
    const { rerender } = render(<Harness session={session} />)
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Cima 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    // Main echoes this window's change, then the TV changes the same photo.
    rerender(<Harness session={{ ...session, framings: { 'top-1': { zoom: 1.25, panX: 0, panY: 0, rotation: 0 } } }} />)
    rerender(<Harness session={{ ...session, framings: { 'top-1': { zoom: 3, panX: 0, panY: 0, rotation: 20 } } }} />)
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Cima 1: zoom 3× · giro 20°')
  })

  it('shows the framing main already has', async () => {
    stubBridge()
    render(<Harness session={eventState({ taken: 3, phase: { kind: 'review' }, framings: { 'top-1': { zoom: 2, panX: 0, panY: 0, rotation: -10 } } })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Cima 1' }))
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Cima 1: zoom 2× · giro -10°')
  })

  it('is not offered once the montage is written', () => {
    stubBridge()
    render(<Harness session={eventState({ taken: 3, phase: { kind: 'printed', fileName: '21-45-08.jpg' } })} />)
    expect(screen.queryByRole('button', { name: /Enquadrar/ })).toBeNull()
    expect(screen.queryByTestId('framing-controls')).toBeNull()
  })

  it('draws the photo inside the slot, clipped to its rounded box, where the composer puts it', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    const { api } = stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    render(<Harness session={eventState({ taken: 1, framings: { 'bottom-1': { zoom: 2, panX: 0.5, panY: 0, rotation: 0 } } })} />)
    const photos = await screen.findAllByTestId('framing-photo')
    // Photo 1 fills Cima 1 and Baixo 1, each in its own mask.
    expect(photos).toHaveLength(2)
    expect(api.session.getPhoto).toHaveBeenCalledWith(1)
    for (const mask of screen.getAllByTestId('framing-photo-mask')) {
      expect(mask).toHaveClass('overflow-hidden')
    }
    const baixo = document.querySelector('[data-mask-for="bottom-1"] [data-testid="framing-photo"]') as HTMLImageElement
    expect(baixo.style.transform).toMatch(/^translate\(-50%, -50%\) translate\(-?[\d.]+%, -?[\d.]+%\) rotate\(270deg\)$/)
    vi.unstubAllGlobals()
  })

  it.each(['tv', 'laptop'] as const)('puts each tap area on its photo box on the %s, and the handle above them inside the selected box', async (surface) => {
    stubBridge()
    const base = eventState({ taken: 3, phase: { kind: 'review' } })
    const session = { ...base, slots: [...TWO_STRIPS_SEED] }
    render(<Harness surface={surface} session={session} />)
    const overlay = screen.getByTestId('framing-overlay')
    const areas = [...overlay.querySelectorAll<HTMLElement>('[data-slot-id]')]
    expect(areas).toHaveLength(TWO_STRIPS_SEED.length)
    const rects = areas.map((area) => sheetRect(area))
    guideBoxes().forEach((box, at) => {
      expect(areas[at]!.style.transform).toBe('')
      expect(rects[at]!.left).toBeCloseTo(box.rect.left, 2)
      expect(rects[at]!.top).toBeCloseTo(box.rect.top, 2)
      expect(rects[at]!.width).toBeCloseTo(box.rect.width, 2)
      expect(rects[at]!.height).toBeCloseTo(box.rect.height, 2)
    })
    // No tap area covers another one.
    for (const [at, a] of rects.entries()) for (const b of rects.slice(at + 1)) expect(overlaps(a, b)).toBe(false)

    await userEvent.click(areas[0]!)
    const handle = screen.getByTestId('framing-rotate-handle')
    // Painted last, so no tap area sits above it; held by a wrapper the size of the selected box.
    expect(overlay.lastElementChild).toContainElement(handle)
    expect(sheetRect(handle.parentElement!)).toEqual(rects[0])
  })

  it('turns the photo by dragging the handle', () => {
    const { api } = stubBridge()
    render(<Harness session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    vi.spyOn(screen.getByTestId('framing-overlay'), 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1844, height: 1240 } as DOMRect)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Enquadrar Cima 1' }), { pointerId: 1, button: 0, clientX: 299, clientY: 310 })
    fireEvent.pointerUp(screen.getByRole('button', { name: 'Enquadrar Cima 1' }), { pointerId: 1, button: 0, clientX: 299, clientY: 310 })
    const handle = screen.getByTestId('framing-rotate-handle')
    // Cima 1's box is centered at 299/310: from below the center to its right is a quarter turn back.
    fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 299, clientY: 560 })
    fireEvent.pointerMove(handle, { pointerId: 2, button: 0, clientX: 549, clientY: 310 })
    fireEvent.pointerUp(handle, { pointerId: 2, button: 0, clientX: 549, clientY: 310 })
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Cima 1: zoom 1× · giro -90°')
    expect(api.session.setFraming).toHaveBeenCalledWith(expect.objectContaining({ slotId: 'top-1' }))
  })

  it('zooms with the wheel over the handle too, without scrolling the page', async () => {
    stubBridge()
    render(<Harness session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Cima 1' }))
    const wheel = new WheelEvent('wheel', { deltaY: -500, bubbles: true, cancelable: true })
    act(() => {
      screen.getByTestId('framing-rotate-handle').dispatchEvent(wheel)
    })
    expect(wheel.defaultPrevented).toBe(true)
    expect(screen.getByTestId('framing-readout')).toHaveTextContent(/Cima 1: zoom 2,7\d*× · giro 0°/)
  })

  it.each([
    ['the handle first', 'handle', 'photo'],
    ['the photo first', 'photo', 'handle'],
  ] as const)('pinches to zoom with one finger on the handle, %s', (_name, first, second) => {
    stubBridge()
    render(<Harness surface="tv" session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    vi.spyOn(screen.getByTestId('framing-overlay'), 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 1844, height: 1240 } as DOMRect)
    const photo = screen.getByRole('button', { name: 'Enquadrar Cima 1' })
    fireEvent.pointerDown(photo, { pointerId: 9, button: 0, clientX: 299, clientY: 310 })
    fireEvent.pointerUp(photo, { pointerId: 9, button: 0, clientX: 299, clientY: 310 })
    const target = { handle: screen.getByTestId('framing-rotate-handle'), photo }
    // Two fingers on one vertical line through the box center, moving apart: zoom 2×, no turn.
    const at = (pointerId: number, y: number) => ({ pointerId, button: 0, clientX: 299, clientY: y })
    fireEvent.pointerDown(target[first], at(1, first === 'handle' ? 560 : 260))
    fireEvent.pointerDown(target[second], at(2, second === 'handle' ? 560 : 260))
    const [handleId, photoId] = first === 'handle' ? [1, 2] : [2, 1]
    fireEvent.pointerMove(target.handle, at(handleId, 710))
    fireEvent.pointerMove(target.photo, at(photoId, 110))
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Cima 1: zoom 2× · giro 0°')
  })

  it('keeps focus on the slot while its handle is dragged', async () => {
    stubBridge()
    render(<Harness session={eventState({ taken: 3, phase: { kind: 'review' } })} />)
    const slot = screen.getByRole('button', { name: 'Enquadrar Cima 1' })
    await userEvent.click(slot)
    const down = fireEvent.pointerDown(screen.getByTestId('framing-rotate-handle'), { pointerId: 3, button: 0, clientX: 10, clientY: 10 })
    expect(down).toBe(false)
    expect(slot).toHaveFocus()
  })

  it('clips a moved, enlarged slot to its fixed gray box with exactly one photo', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    const base = eventState({ taken: 1 })
    const slots = TWO_STRIPS_SEED.map((slot) => (slot.id === 'bottom-1' ? { ...slot, left: 20, top: 500, width: 900, height: 700, angle: 0 } : slot))
    render(<Harness session={{ ...base, slots }} />)
    await screen.findAllByTestId('framing-photo')
    const mask = document.querySelector<HTMLElement>('[data-mask-for="bottom-1"]')!
    // Baixo 1's gray box, 62/733 602×402 on the 1844×1240 sheet, not the moved slot.
    expect(parseFloat(mask.style.left)).toBeCloseTo((62 / 1844) * 100, 3)
    expect(parseFloat(mask.style.width)).toBeCloseTo((602 / 1844) * 100, 3)
    expect(mask).toHaveClass('overflow-hidden')
    expect(mask.style.borderRadius).not.toBe('')
    // One photo per box, no underlay copy; planned on the box, so it fills it whatever the card.
    expect(mask.querySelectorAll('img')).toHaveLength(1)
    const span = mask.querySelector<HTMLElement>('[data-testid="framing-photo"]')!.parentElement!
    expect(parseFloat(span.style.left)).toBeCloseTo(0, 3)
    expect(parseFloat(span.style.width)).toBeCloseTo(100, 3)
    vi.unstubAllGlobals()
  })
})
