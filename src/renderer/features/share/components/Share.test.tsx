import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ShareState } from '@shared/ipc'
import { SHARE_OFF, stubBridge } from '@renderer/test/bridge'
import { ShareQrPanel } from './ShareQrPanel'
import { ShareSettingsCard } from './ShareSettingsCard'

const RUNNING: ShareState = {
  status: 'running',
  error: null,
  host: '192.168.137.1',
  port: 8787,
  ssid: 'Festa',
  wifiQr: 'WIFI:T:WPA;S:Festa;P:segredo;;',
  url: 'http://192.168.137.1:8787/p/abc',
  hotspotFailed: false,
  firewallBlocked: false,
  revision: 0,
}

describe('ShareQrPanel (DESIGN §17)', () => {
  it('shows nothing until the round has a link', () => {
    const { container } = render(<ShareQrPanel state={SHARE_OFF} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the Wi-Fi QR first, then the photo link', () => {
    stubBridge()
    render(<ShareQrPanel state={RUNNING} />)
    expect(screen.getByText('1. Conecte-se ao Wi-Fi')).toBeInTheDocument()
    expect(screen.getByText('2. Escaneie para baixar')).toBeInTheDocument()
    expect(screen.getByTestId('share-qr-wifi')).toHaveAttribute('data-qr-text', RUNNING.wifiQr)
    expect(screen.getByTestId('share-qr-link')).toHaveAttribute('data-qr-text', RUNNING.url)
  })

  it('leaves out the Wi-Fi step without an SSID', () => {
    render(<ShareQrPanel state={{ ...RUNNING, ssid: '', wifiQr: null }} />)
    expect(screen.queryByTestId('share-qr-wifi')).toBeNull()
    expect(screen.getByText('1. Escaneie para baixar')).toBeInTheDocument()
  })
})

describe('ShareSettingsCard (DESIGN §17)', () => {
  const openDialog = () => fireEvent.click(screen.getByRole('button', { name: 'Configurar' }))

  it('shows one short row on the home screen', async () => {
    stubBridge({ share: { getState: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard />)
    expect(await screen.findByTestId('share-status')).toHaveTextContent('Funcionando em Festa')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows only the switch, the status, Tentar de novo and Fechar, and closes with Escape', async () => {
    stubBridge({ share: { getState: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    const dialog = screen.getByRole('dialog', { name: 'Foto no celular' })
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).toBeChecked()
    expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa')
    expect(dialog.querySelectorAll('input')).toHaveLength(1)
    expect(dialog.querySelectorAll('button')).toHaveLength(2)
    expect(dialog).not.toHaveTextContent('http://')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('saves the switch at once', async () => {
    const { api } = stubBridge({ share: { setEnabled: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    expect(screen.getByTestId('share-status')).toHaveTextContent('Desligado')
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa'))
    expect(api.share.setEnabled).toHaveBeenCalledWith(true)
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).toBeChecked()
  })

  it('asks for confirmation before turning off during an active event and keeps it on when cancelled', async () => {
    const { api } = stubBridge({ share: { getState: () => Promise.resolve(RUNNING), setEnabled: () => Promise.resolve(SHARE_OFF) } })
    render(<ShareSettingsCard eventOpen />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    expect(api.share.setEnabled).not.toHaveBeenCalled()
    const confirm = screen.getByRole('alertdialog', { name: 'Desligar Foto no celular?' })
    expect(confirm).toHaveTextContent(/convidados não vão conseguir baixar/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.share.setEnabled).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).toBeChecked()
    // Confirming turns it off.
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    fireEvent.click(screen.getByRole('button', { name: 'Desligar' }))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Desligado'))
    expect(api.share.setEnabled).toHaveBeenCalledWith(false)
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).not.toBeChecked()
  })

  it('turns on during an active event without asking for confirmation', async () => {
    const { api } = stubBridge({ share: { getState: () => Promise.resolve(SHARE_OFF), setEnabled: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard eventOpen />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa'))
    expect(api.share.setEnabled).toHaveBeenCalledWith(true)
  })

  it('after a failed hotspot sync, the switch on then off ends on Desligado', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...SHARE_OFF, hotspotFailed: true }) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    const toggle = screen.getByLabelText('Mostrar QR code para baixar a foto')
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Ligue o Hotspot móvel'))
    fireEvent.click(toggle)
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Desligado'))
  })

  it('never says it works after a failed hotspot sync, even with the server up, since the Wi-Fi QR may be wrong', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...RUNNING, hotspotFailed: true }) } })
    render(<ShareSettingsCard />)
    expect(await screen.findByTestId('share-status')).toHaveTextContent('Não está funcionando. Veja em Configurar.')
  })

  it('says plainly when another program holds the port', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...SHARE_OFF, status: 'error', error: 'port-in-use' }) } })
    render(<ShareSettingsCard />)
    expect(await screen.findByTestId('share-status')).toHaveTextContent('Não está funcionando. Veja em Configurar.')
    openDialog()
    expect(screen.getByTestId('share-status')).toHaveTextContent('outro programa está usando a porta')
  })

  it('keeps the keyboard focus on the switch and on Tentar de novo while they work', async () => {
    stubBridge({ share: { getState: () => Promise.resolve(RUNNING), setEnabled: () => new Promise<ShareState>(() => {}), syncHotspot: () => new Promise<ShareState>(() => {}) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    const toggle = screen.getByLabelText('Mostrar QR code para baixar a foto')
    toggle.focus()
    fireEvent.click(toggle)
    expect(toggle).toHaveFocus()
    expect(toggle).not.toBeDisabled()
    const retry = screen.getByRole('button', { name: 'Tentar de novo' })
    retry.focus()
    fireEvent.click(retry)
    expect(retry).toHaveFocus()
  })

  it('says so when the switch could not be saved', async () => {
    stubBridge({ share: { setEnabled: () => Promise.reject(new Error('refused')) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Não foi possível salvar'))
  })

  it('tells the operator what to do when the hotspot did not turn on at app start', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...SHARE_OFF, hotspotFailed: true }) } })
    render(<ShareSettingsCard />)
    expect(await screen.findByTestId('share-status')).toHaveTextContent('Não está funcionando. Veja em Configurar.')
    openDialog()
    expect(screen.getByTestId('share-status')).toHaveTextContent('Ligue o Hotspot móvel nas Configurações do Windows')
  })

  it('Tentar de novo runs the hotspot sync and shows it working', async () => {
    let answer: (state: ShareState) => void = () => {}
    const { api } = stubBridge({
      share: { getState: () => Promise.resolve({ ...SHARE_OFF, hotspotFailed: true }), syncHotspot: () => new Promise<ShareState>((resolve) => (answer = resolve)) },
    })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(screen.getByTestId('share-status')).toHaveTextContent('Ligando o Hotspot do Windows')
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toHaveAttribute('aria-disabled', 'true')
    await act(async () => answer(RUNNING))
    expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa')
    expect(api.share.syncHotspot).toHaveBeenCalledTimes(1)
  })

  it('hides Tentar de novo when sharing is off', async () => {
    stubBridge({ share: { getState: () => Promise.resolve(SHARE_OFF) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument()
  })

  it('Tentar de novo shows the failure again when the hotspot still does not turn on', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...SHARE_OFF, hotspotFailed: true }), syncHotspot: () => Promise.reject(new Error('powershell')) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Ligue o Hotspot móvel nas Configurações do Windows'))
  })

  it('warns when Windows Firewall blocks phones and Liberar no Firewall clears it', async () => {
    let answer: (state: ShareState) => void = () => {}
    const { api } = stubBridge({
      share: {
        getState: () => Promise.resolve({ ...RUNNING, firewallBlocked: true }),
        allowFirewall: () => new Promise<ShareState>((resolve) => (answer = resolve)),
      },
    })
    render(<ShareSettingsCard />)
    expect(await screen.findByTestId('share-status')).toHaveTextContent('Não está funcionando. Veja em Configurar.')
    openDialog()
    expect(screen.getByTestId('share-status')).toHaveTextContent('O Firewall do Windows está bloqueando os celulares')
    fireEvent.click(screen.getByRole('button', { name: 'Liberar no Firewall' }))
    expect(screen.getByTestId('share-status')).toHaveTextContent('Liberando no Firewall')
    await act(async () => answer(RUNNING))
    expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa')
    expect(screen.queryByRole('button', { name: 'Liberar no Firewall' })).not.toBeInTheDocument()
    expect(api.share.allowFirewall).toHaveBeenCalledTimes(1)
  })
})
