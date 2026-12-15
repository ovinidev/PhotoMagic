import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eventState, stubBridge } from '@renderer/test/bridge'
import type { ShutterState } from '../hooks/useShutter'
import { CaptureControls } from './CaptureControls'
import { TvTopBar } from './TvTopBar'

beforeEach(() => {
  stubBridge()
})

const shutter = (over: Partial<ShutterState> = {}): ShutterState => ({ trigger: vi.fn(), busy: false, countdown: null, flashing: false, failed: false, ...over })

describe('CaptureControls', () => {
  it('shows 1/1 for a layout with one visible capture', () => {
    const session = eventState()
    render(<CaptureControls session={{ ...session, slots: session.slots.filter((slot) => slot.photo === 1) }} shutter={shutter()} disabled={false} />)
    expect(screen.getByTestId('photo-counter')).toHaveTextContent('1/1')
  })

  it('draws a 240 px iPhone-style shutter with a pressed state and fires on tap', async () => {
    const state = shutter()
    render(<CaptureControls session={eventState({ taken: 1 })} shutter={state} disabled={false} />)
    const button = screen.getByRole('button', { name: 'Tirar foto' })
    expect(button).toHaveClass('size-60', 'rounded-full', 'border-white')
    expect(button.firstElementChild).toHaveClass('bg-shutter', 'group-active:scale-[0.86]')
    expect(screen.getByTestId('photo-counter')).toHaveTextContent('2/3')
    await userEvent.click(button)
    expect(state.trigger).toHaveBeenCalledTimes(1)
  })

  it('takes the photo from the brand symbol in the top-right corner too, and not while a shot runs', async () => {
    const state = shutter()
    const { rerender } = render(<CaptureControls session={eventState({ taken: 0 })} shutter={state} disabled={false} />)
    const corner = screen.getByRole('button', { name: 'Disparar pela logo' })
    expect(screen.getByTestId('capture-mark')).toHaveClass('top-12', 'right-12', 'size-12')
    expect(corner).toHaveClass('absolute', 'top-0', 'right-0', 'size-40')
    await userEvent.click(corner)
    expect(state.trigger).toHaveBeenCalledTimes(1)
    rerender(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter({ busy: true, countdown: 3 })} disabled={false} />)
    expect(screen.getByRole('button', { name: 'Disparar pela logo' })).toBeDisabled()
  })

  it('keeps the corner shutter off while the webcam adjustments are open', () => {
    render(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter()} disabled={false} cornerDisabled />)
    expect(screen.getByRole('button', { name: 'Disparar pela logo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeEnabled()
  })

  it('shows the countdown and disables the shutter while it runs', () => {
    render(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter({ busy: true, countdown: 3 })} disabled={false} />)
    expect(screen.getByTestId('countdown')).toHaveTextContent('3')
    expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeDisabled()
  })

  it('disables the TV gallery during countdown and closes it if a countdown starts while open', async () => {
    stubBridge({ gallery: { list: () => Promise.resolve({ fileNames: ['20-00-00.jpg'] }) } })
    const { rerender } = render(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter()} disabled={false} />)
    const galleryButton = await screen.findByRole('button', { name: 'Abrir a galeria' })
    expect(galleryButton).toBeEnabled()
    await userEvent.click(galleryButton)
    expect(screen.getByRole('dialog', { name: 'Galeria' })).toBeInTheDocument()

    rerender(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter({ busy: true, countdown: 3 })} disabled={false} />)
    expect(screen.queryByRole('dialog', { name: 'Galeria' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Abrir a galeria' })).toBeDisabled()
  })

  it('places an invisible retake button left of the logo that discards the last photo when capturing', async () => {
    const discardLastPhoto = vi.fn(() => Promise.resolve(eventState({ taken: 1 })))
    stubBridge({ session: { discardLastPhoto } })
    const { rerender } = render(<CaptureControls session={eventState({ taken: 0 })} shutter={shutter()} disabled={false} />)
    const hiddenRetake = screen.getByTestId('hidden-retake')
    expect(hiddenRetake).toBeDisabled()
    expect(hiddenRetake).toBeEmptyDOMElement()

    rerender(<CaptureControls session={eventState({ taken: 2 })} shutter={shutter()} disabled={false} />)
    expect(hiddenRetake).toBeEnabled()
    await userEvent.click(hiddenRetake)
    expect(discardLastPhoto).toHaveBeenCalledTimes(1)

    rerender(<CaptureControls session={eventState({ taken: 2 })} shutter={shutter({ busy: true, countdown: 3 })} disabled={false} />)
    expect(hiddenRetake).toBeDisabled()

    rerender(<CaptureControls session={eventState({ taken: 2 })} shutter={shutter()} disabled={false} cornerDisabled />)
    expect(hiddenRetake).toBeDisabled()
  })
})

describe('TvTopBar', () => {
  it('has the adjustments icon and no grid toggle', () => {
    render(<TvTopBar adjusting={false} setAdjusting={() => {}} />)
    expect(screen.getByRole('button', { name: /ajust/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grade de terços' })).toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
