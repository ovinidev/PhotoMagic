import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { eventState, stubBridge } from '@renderer/test/bridge'
import { RoundControls } from './RoundControls'

const LIVE_CAMERA = { kind: 'live' as const, label: 'Logitech', width: 1920, height: 1080 }

describe('RoundControls', () => {
  it('asks the TV for a photo and changes the shared timer and copies (RF06, RF07, RF10)', async () => {
    const { api } = stubBridge({ camera: { getStatus: () => Promise.resolve(LIVE_CAMERA) } })
    render(<RoundControls session={eventState({ copies: 1 })} />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Tirar foto' }))
    expect(api.session.requestShutter).toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Timer'), '10 s')
    expect(api.session.setTimer).toHaveBeenCalledWith(10)
    expect(screen.getByRole('button', { name: 'Menos' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Mais' }))
    expect(api.session.adjustCopies).toHaveBeenCalledWith(1)
  })

  it('sends both taps before refresh and reports rejected commands', async () => {
    const { api } = stubBridge()
    api.session.adjustCopies.mockRejectedValueOnce(new Error('IPC'))
    render(<RoundControls session={eventState()} />)
    const more = screen.getByRole('button', { name: 'Mais' })
    await userEvent.click(more)
    expect(await screen.findByRole('alert')).toHaveTextContent('Falha no comando')
    await userEvent.click(more)
    expect(api.session.adjustCopies.mock.calls).toEqual([[1], [1]])
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('disables Tirar foto without a live camera and disables both shutter and timer while counting down', async () => {
    const { pushCamera } = stubBridge({ camera: { getStatus: () => Promise.resolve({ kind: 'error', reason: 'not-found' }) } })
    render(<RoundControls session={eventState()} />)
    expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeDisabled()
    expect(screen.getByLabelText('Timer')).toBeEnabled()

    act(() => pushCamera({ ...LIVE_CAMERA, busy: true }))
    expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeDisabled()
    expect(screen.getByLabelText('Timer')).toBeDisabled()

    act(() => pushCamera(LIVE_CAMERA))
    expect(screen.getByRole('button', { name: 'Tirar foto' })).toBeEnabled()
    expect(screen.getByLabelText('Timer')).toBeEnabled()
  })

  it('stops Mais at 10 and hides the shutter outside capturing', () => {
    stubBridge()
    render(<RoundControls session={eventState({ copies: 10, taken: 3, phase: { kind: 'review' } })} />)
    expect(screen.getByTestId('laptop-copies')).toHaveTextContent('10 Cópias')
    expect(screen.getByRole('button', { name: 'Mais' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Tirar foto' })).not.toBeInTheDocument()
  })

  it('shows a print failure in pt-BR', () => {
    stubBridge()
    render(<RoundControls session={eventState({ taken: 3, phase: { kind: 'print-failed', reason: 'cut-unavailable', detail: '', fileName: null } })} />)
    expect(screen.getByTestId('round-status')).toHaveTextContent('Não foi possível ajustar o corte da impressora')
  })

  it('shows the driver detail under a failure, on the laptop only', () => {
    stubBridge()
    render(<RoundControls session={eventState({ taken: 3, phase: { kind: 'print-failed', reason: 'unreported', detail: 'Win32Exception 0x6BA', fileName: '21-45-08.jpg' } })} />)
    expect(screen.getByTestId('round-status')).toHaveTextContent('Não foi possível imprimir. O driver não informou papel nem ribbon')
    expect(screen.getByTestId('round-status-detail')).toHaveTextContent('Detalhe técnico: Win32Exception 0x6BA')
  })

  it('shows QR no ar na TV after printing when share is running', async () => {
    stubBridge({
      share: {
        getState: () =>
          Promise.resolve({
            status: 'running',
            error: null,
            host: '192.168.1.10',
            port: 3000,
            ssid: 'FotoMagica',
            wifiQr: 'WIFI:T:WPA;S:FotoMagica;;',
            url: 'http://192.168.1.10:3000/p/abc',
            hotspotFailed: false,
            firewallBlocked: false,
            revision: 1,
          }),
      },
    })
    render(<RoundControls session={eventState({ taken: 3, phase: { kind: 'printed', fileName: '21-45-08.jpg' } })} />)
    expect(await screen.findByTestId('round-share-status')).toHaveTextContent('QR no ar na TV.')
  })
})
