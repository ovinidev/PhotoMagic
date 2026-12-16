import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { eventState, stubBridge } from '@renderer/test/bridge'
import { OperatorApp } from './OperatorApp'

describe('OperatorApp', () => {
  it('requires a session before opening home and retries a failed load', async () => {
    const { api } = stubBridge()
    api.session.getState.mockRejectedValueOnce(new Error('IPC'))
    render(<OperatorApp />)
    const retry = await screen.findByRole('button', { name: 'Tentar novamente' })
    expect(screen.queryByText('Novo evento')).toBeNull()
    await userEvent.click(retry)
    expect(await screen.findByText('Novo evento')).toBeInTheDocument()
  })

  it('expires the log success notice and leaves a later failure visible', async () => {
    const { api } = stubBridge()
    render(<OperatorApp />)
    const button = await screen.findByTestId('download-logs-button')
    vi.useFakeTimers()
    try {
      await act(async () => button.click())
      expect(screen.getByText('Logs salvos')).toBeVisible()
      act(() => vi.advanceTimersByTime(4000))
      expect(screen.queryByText('Logs salvos')).toBeNull()
      await act(async () => button.click())
      api.app.downloadLogs.mockRejectedValueOnce(new Error('disk'))
      await act(async () => button.click())
      act(() => vi.advanceTimersByTime(4000))
      expect(screen.getByText('Erro ao salvar logs')).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the create-event home with Iniciar evento disabled', async () => {
    stubBridge()
    render(<OperatorApp />)

    // RNF12: the full logo at startup, until main answers whether an event is open.
    expect(screen.getByTestId('startup-splash')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Novo evento' })).toBeInTheDocument()
    expect(screen.queryByTestId('startup-splash')).toBeNull()
    expect(screen.getByRole('button', { name: 'Iniciar evento' })).toBeDisabled()
    expect(await screen.findByText('Versão 0.1.0')).toBeInTheDocument()
  })

  it('shows the loading state, then an error when the bridge fails', async () => {
    stubBridge({ app: { getVersion: () => Promise.reject(new Error('ipc down')) } })
    render(<OperatorApp />)

    expect(screen.getByText('Carregando versão…')).toBeInTheDocument()
    expect(await screen.findByText('Não foi possível ler a versão do app')).toBeInTheDocument()
  })

  it('shows a discreet update line only while an update downloads or waits for quit', async () => {
    const { pushUpdate } = stubBridge()
    render(<OperatorApp />)
    expect(await screen.findByText('Versão 0.1.0')).toBeInTheDocument()
    expect(screen.queryByTestId('update-status')).toBeNull()

    act(() => pushUpdate({ kind: 'downloading', version: '0.2.0', percent: 42 }))
    expect(screen.getByTestId('update-status')).toHaveTextContent('Baixando atualização 0.2.0 (42%)')

    act(() => pushUpdate({ kind: 'ready', version: '0.2.0' }))
    expect(screen.getByTestId('update-status')).toHaveTextContent('Atualização 0.2.0 pronta: o app reinicia sozinho para instalar quando nenhum evento estiver aberto')
    act(() => pushUpdate({ kind: 'ready', version: '0.2.0', restarting: true }))
    expect(screen.getByTestId('update-status')).toHaveTextContent('Atualização 0.2.0: reiniciando para instalar…')

    act(() => pushUpdate({ kind: 'idle' }))
    expect(screen.queryByTestId('update-status')).toBeNull()
  })

  it('has no zoom buttons in the header, but Ctrl + and Ctrl + wheel still zoom (DESIGN §3)', async () => {
    const { api } = stubBridge()
    render(<OperatorApp />)
    expect(await screen.findByText('Versão 0.1.0')).toBeInTheDocument()
    expect(screen.queryByTestId('zoom-controls')).toBeNull()
    expect(screen.queryByRole('button', { name: /zoom/i })).toBeNull()

    await userEvent.keyboard('{Control>}={/Control}')
    expect(api.zoom.step).toHaveBeenLastCalledWith('in')
    act(() => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, cancelable: true })))
    expect(api.zoom.step).toHaveBeenLastCalledWith('out')
  })

  it('shows the app name next to the logo in the header', async () => {
    stubBridge()
    render(<OperatorApp />)
    expect(await screen.findByText('Foto Mágica')).toBeInTheDocument()
  })

  it('switches to the event screen when main opens an event, and back on Encerrar evento', async () => {
    const { pushSession, api } = stubBridge({
      camera: { getStatus: () => Promise.resolve({ kind: 'live', label: 'Cam', width: 1920, height: 1080 }) },
    })
    render(<OperatorApp />)
    expect(await screen.findByRole('heading', { name: 'Novo evento' })).toBeInTheDocument()

    act(() => pushSession(eventState({ taken: 1 })))
    expect(await screen.findByTestId('event-title')).toHaveTextContent('Aniversário AJ')
    expect(screen.getByTestId('round-status')).toHaveTextContent('Foto 2/3')
    expect(await screen.findByRole('button', { name: 'Tirar foto' })).toBeEnabled()

    await userEvent.click(screen.getByRole('button', { name: 'Encerrar evento' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Encerrar evento?' })
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toHaveFocus()
    expect(api.event.end).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Encerrar evento' }))
    expect(api.event.end).toHaveBeenCalled()
    act(() => pushSession({ kind: 'idle' }))
    expect(await screen.findByRole('heading', { name: 'Novo evento' })).toBeInTheDocument()
  })

  it('opens the slot editor over the form and closes it with Concluir, keeping the typed name', async () => {
    stubBridge()
    render(<OperatorApp />)
    await userEvent.type(await screen.findByLabelText('Nome do evento'), 'Festa')
    await userEvent.click(screen.getByRole('button', { name: 'Editar posições das fotos' }))
    const dialog = await screen.findByRole('dialog', { name: 'Posições das fotos' })
    expect(await within(dialog).findAllByRole('button', { name: /^(Cima|Baixo) \d, foto \d$/ })).toHaveLength(5)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Concluir' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nome do evento')).toHaveValue('Festa')
  })

  it('goes home without ending the event, and Continuar evento returns to it as it is now', async () => {
    const { pushSession, api } = stubBridge()
    render(<OperatorApp />)
    expect(await screen.findByRole('heading', { name: 'Novo evento' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continuar evento' })).not.toBeInTheDocument()

    act(() => pushSession(eventState({ taken: 1 })))
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar ao início' }))
    expect(await screen.findByRole('heading', { name: 'Novo evento' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Encerrar evento' })).not.toBeInTheDocument()
    expect(api.event.end).not.toHaveBeenCalled()

    // A guest takes a photo on the TV meanwhile: the laptop stays at home.
    act(() => pushSession(eventState({ taken: 2 })))
    await userEvent.click(screen.getByRole('button', { name: 'Continuar evento' }))
    expect(await screen.findByTestId('event-title')).toHaveTextContent('Aniversário AJ')
    expect(screen.getByTestId('round-status')).toHaveTextContent('Foto 3/3')
  })

  it('drops Continuar evento when the event ends, and opens the next event on its own screen', async () => {
    const { pushSession } = stubBridge()
    render(<OperatorApp />)
    await screen.findByRole('heading', { name: 'Novo evento' })
    act(() => pushSession(eventState({ taken: 1 })))
    await userEvent.click(await screen.findByRole('button', { name: 'Voltar ao início' }))
    act(() => pushSession({ kind: 'idle' }))
    expect(screen.queryByRole('button', { name: 'Continuar evento' })).not.toBeInTheDocument()
    act(() => pushSession(eventState({ taken: 0 })))
    expect(await screen.findByTestId('event-title')).toBeInTheDocument()
  })
})
