import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { EventSession } from '@shared/ipc'
import { TWO_STRIPS_SEED } from '@shared/layout'
import { eventState, stubBridge } from '@renderer/test/bridge'
import { useFramingEditor, type FramingSurface } from './FramingEditor'

function Harness({ session, surface, composed = {} }: { session: EventSession; surface?: FramingSurface; composed?: EventSession['framings'] }) {
  const { overlay, controls, onPreviewShown } = useFramingEditor(session, surface)
  return (
    <div>
      {/* Stands for the preview image: loading it says which framings it was composed with. */}
      <img data-testid="preview" alt="" onLoad={() => onPreviewShown(composed)} />
      {overlay}
      {controls}
    </div>
  )
}

describe('useFramingEditor (RF09)', () => {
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

    await userEvent.click(screen.getByRole('button', { name: 'Girar para a direita' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: 0, rotation: 5 } })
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
    await userEvent.click(screen.getByRole('button', { name: 'Girar para a esquerda' }))
    expect(api.session.setFraming).toHaveBeenLastCalledWith({ slotId: 'bottom-1', framing: { zoom: 1.25, panX: 0, panY: 0, rotation: -5 } })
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

  it('draws a live photo only while a slot is being framed, in one upright clip with no rotated layer inside', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    const { api } = stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    const session = eventState({ taken: 1, framings: { 'bottom-1': { zoom: 2, panX: 0.5, panY: 0, rotation: 0 } } })
    const { rerender } = render(<Harness session={session} composed={session.framings} />)
    fireEvent.load(screen.getByTestId('preview'))
    await vi.waitFor(() => expect(api.session.getPhoto).toHaveBeenCalledWith(1))
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Baixo 1' }))
    // At rest, and after a plain tap, the flat preview is the only image of the slot.
    expect(screen.queryByTestId('framing-photo-mask')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    const photo = await screen.findByTestId<HTMLImageElement>('framing-photo')
    const mask = screen.getByTestId('framing-photo-mask')
    expect(mask).toHaveAttribute('data-mask-for', 'bottom-1')
    expect(mask).toHaveClass('overflow-hidden')
    expect(photo.parentElement).toBe(mask)
    expect(mask.children).toHaveLength(1)
    // Cima 1 uses the same capture and stays flat. The card's 270° is on the image itself.
    expect(photo.style.transform).toBe('translate(-50%, -50%) rotate(270deg)')

    // Main echoes the change before its preview is composed: the live photo stays.
    const next = { 'bottom-1': { zoom: 2.5, panX: 0.5, panY: 0, rotation: 0 } }
    rerender(<Harness session={{ ...session, framings: next }} composed={session.framings} />)
    fireEvent.load(screen.getByTestId('preview'))
    expect(screen.getByTestId('framing-photo')).toBeInTheDocument()

    // The recomposed preview is on screen: back to the flat image alone.
    rerender(<Harness session={{ ...session, framings: next }} composed={next} />)
    fireEvent.load(screen.getByTestId('preview'))
    expect(screen.queryByTestId('framing-photo-mask')).toBeNull()
    expect(screen.getByTestId('framing-readout')).toHaveTextContent('Baixo 1: zoom 2,5× · giro 0°')
    vi.unstubAllGlobals()
  })

  it('keeps the live photo through the echo of its own earlier send, and drops it when the other window moves the slot', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    const session = eventState({ taken: 1 })
    const { rerender } = render(<Harness session={session} />)
    fireEvent.load(screen.getByTestId('preview'))
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Cima 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    await screen.findByTestId('framing-photo')

    rerender(<Harness session={{ ...session, framings: { 'top-1': { zoom: 1.25, panX: 0, panY: 0, rotation: 0 } } }} />)
    expect(screen.getByTestId('framing-photo')).toBeInTheDocument()

    rerender(<Harness session={{ ...session, framings: { 'top-1': { zoom: 3, panX: 0, panY: 0, rotation: 20 } } }} />)
    expect(screen.queryByTestId('framing-photo-mask')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('clips a moved, enlarged slot to its fixed gray box with exactly one photo', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1080, height: 1920, close: () => {} })))
    stubBridge({ session: { getPhoto: () => Promise.resolve(new Uint8Array([1, 2, 3])) } })
    const base = eventState({ taken: 1 })
    const slots = TWO_STRIPS_SEED.map((slot) => (slot.id === 'bottom-1' ? { ...slot, left: 20, top: 500, width: 900, height: 700, angle: 0 } : slot))
    render(<Harness session={{ ...base, slots }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Enquadrar Baixo 1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Aproximar' }))
    const photo = await screen.findByTestId<HTMLImageElement>('framing-photo')
    const mask = screen.getByTestId('framing-photo-mask')
    // Baixo 1's gray box, 62/733 602×402 on the 1844×1240 sheet, not the moved slot.
    expect(parseFloat(mask.style.left)).toBeCloseTo((62 / 1844) * 100, 3)
    expect(parseFloat(mask.style.width)).toBeCloseTo((602 / 1844) * 100, 3)
    expect(mask).toHaveClass('overflow-hidden')
    expect(mask.style.borderRadius).not.toBe('')
    // One photo per box, no underlay copy; planned on the box, so it is centered on it whatever the card.
    expect(mask.querySelectorAll('img')).toHaveLength(1)
    expect(parseFloat(photo.style.left)).toBeCloseTo(50, 0)
    expect(parseFloat(photo.style.top)).toBeCloseTo(50, 0)
    vi.unstubAllGlobals()
  })
})
