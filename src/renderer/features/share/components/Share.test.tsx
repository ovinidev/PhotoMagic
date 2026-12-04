import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ShareState } from '@shared/ipc'
import { defaultShareSettings } from '@shared/share'
import { SHARE_OFF, stubBridge } from '@renderer/test/bridge'
import { EventGalleryQr } from './EventGalleryQr'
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
  galleryUrl: 'http://192.168.137.1:8787/e/xyz',
  hotspotFailed: false,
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
  it('starts collapsed to one row with the status', async () => {
    stubBridge()
    render(<ShareSettingsCard />)
    const toggle = await screen.findByRole('button', { name: 'Configurar' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText('Nome do Wi-Fi (SSID)')).toBeNull()
    expect(screen.getByTestId('share-status')).toHaveTextContent('Desligado')
  })

  it('opens the fields in a dialog and closes it with Escape', async () => {
    stubBridge()
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    expect(screen.getByRole('dialog', { name: 'Foto no celular' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('saves the Wi-Fi and the address', async () => {
    const { api } = stubBridge({ share: { saveSettings: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    fireEvent.change(screen.getByLabelText('Nome do Wi-Fi (SSID)'), { target: { value: 'Festa' } })
    fireEvent.change(screen.getByLabelText('Senha do Wi-Fi'), { target: { value: 'segredo-da-festa' } })
    fireEvent.change(screen.getByLabelText('Endereço do notebook'), { target: { value: '192.168.137.1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    const expected = { ...defaultShareSettings(), enabled: true, hostOverride: '192.168.137.1', wifi: { ...defaultShareSettings().wifi, ssid: 'Festa', password: 'segredo-da-festa' } }
    await waitFor(() => expect(api.share.saveSettings).toHaveBeenCalledWith(expected))
    expect(await screen.findByText(/Ativo em http:\/\/192\.168\.137\.1:8787/)).toBeInTheDocument()
  })

  it('refuses a bad address without saving', async () => {
    const { api } = stubBridge()
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    fireEvent.change(screen.getByLabelText('Endereço do notebook'), { target: { value: '192.168.1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText(/Confira a porta/)).toBeInTheDocument()
    expect(api.share.saveSettings).not.toHaveBeenCalled()
  })
})

describe('ShareSettingsCard: automatic Windows hotspot at app start (DESIGN §17)', () => {
  it('shows a one-line notice on the home row and the full text in the dialog', async () => {
    stubBridge({ share: { getState: () => Promise.resolve({ ...SHARE_OFF, hotspotFailed: true }) } })
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)')
    render(<ShareSettingsCard />)
    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent('O Hotspot do Windows não ligou. Veja em Configurar.')
    expect(notice).toHaveClass('truncate')
    fireEvent.click(screen.getByRole('button', { name: 'Configurar' }))
    expect(screen.getByTestId('hotspot-status')).toHaveTextContent('Não foi possível ligar o Hotspot do Windows sozinho')
    vi.restoreAllMocks()
  })

  const hotspotWifi = { ...defaultShareSettings().wifi, ssid: 'NOTEBOOK 1234', password: 'senha-nova' }

  it('saves the password main synced while the dialog was closed, even when only the password changed', async () => {
    let saved = { ...defaultShareSettings(), wifi: { ...hotspotWifi, password: 'senha-velha' } }
    const { api, pushShare } = stubBridge({ share: { getSettings: () => Promise.resolve(saved), saveSettings: () => Promise.resolve(SHARE_OFF) } })
    render(<ShareSettingsCard />)
    await screen.findByRole('button', { name: 'Configurar' })
    saved = { ...saved, wifi: hotspotWifi }
    act(() => pushShare({ ...SHARE_OFF, ssid: 'NOTEBOOK 1234', revision: 1 }))
    await waitFor(() => expect(api.share.getSettings).toHaveBeenCalledTimes(2))
    fireEvent.click(screen.getByRole('button', { name: 'Configurar' }))
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.share.saveSettings).toHaveBeenCalledWith({ ...saved, enabled: true }))
  })

  it('saves the share as turned on when the sync ran while the dialog was open and untouched', async () => {
    let saved = { ...defaultShareSettings(), wifi: { ...hotspotWifi, password: 'senha-velha' } }
    const { api, pushShare } = stubBridge({ share: { getSettings: () => Promise.resolve(saved), saveSettings: () => Promise.resolve(SHARE_OFF) } })
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    saved = { ...saved, enabled: true, wifi: hotspotWifi }
    act(() => pushShare({ ...SHARE_OFF, ssid: 'NOTEBOOK 1234', revision: 1 }))
    await waitFor(() => expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).toBeChecked())
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(api.share.saveSettings).toHaveBeenCalledWith(saved))
  })

  it('keeps the share switch the operator turned off while the sync ran', async () => {
    let saved = { ...defaultShareSettings(), enabled: true, wifi: hotspotWifi }
    const { pushShare } = stubBridge({ share: { getSettings: () => Promise.resolve(saved) } })
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    saved = { ...saved, wifi: { ...hotspotWifi, password: 'outra-senha' } }
    act(() => pushShare({ ...SHARE_OFF, ssid: 'NOTEBOOK 1234', revision: 1 }))
    await waitFor(() => expect(screen.getByLabelText('Senha do Wi-Fi')).toHaveValue('outra-senha'))
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).not.toBeChecked()
  })

  it('takes the synced Wi-Fi into an open dialog, unless the operator is editing the Wi-Fi', async () => {
    let saved = { ...defaultShareSettings(), enabled: true, wifi: { ...hotspotWifi, password: 'senha-velha' } }
    const { pushShare } = stubBridge({ share: { getSettings: () => Promise.resolve(saved) } })
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    fireEvent.change(screen.getByLabelText('Endereço do notebook'), { target: { value: '192.168.137.1' } })
    saved = { ...saved, wifi: hotspotWifi }
    act(() => pushShare({ ...SHARE_OFF, ssid: 'NOTEBOOK 1234', revision: 1 }))
    await waitFor(() => expect(screen.getByLabelText('Senha do Wi-Fi')).toHaveValue('senha-nova'))
    // The operator's other edits stay.
    expect(screen.getByLabelText('Endereço do notebook')).toHaveValue('192.168.137.1')

    fireEvent.change(screen.getByLabelText('Senha do Wi-Fi'), { target: { value: 'digitada-agora' } })
    saved = { ...saved, wifi: { ...hotspotWifi, password: 'outra-do-sync' } }
    act(() => pushShare({ ...SHARE_OFF, ssid: 'NOTEBOOK 1234', revision: 2 }))
    await act(async () => {})
    expect(screen.getByLabelText('Senha do Wi-Fi')).toHaveValue('digitada-agora')
  })
})

describe('ShareSettingsCard: Wi-Fi password and Windows hotspot (DESIGN §17)', () => {
  afterEach(() => vi.restoreAllMocks())

  const saved = { ...defaultShareSettings(), enabled: true, wifi: { ssid: 'evento', password: '123', security: 'WPA' as const, hidden: true } }
  const open = async (userAgent = 'Mozilla/5.0 (Windows NT 10.0)') => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent)
    render(<ShareSettingsCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
  }

  it('loads a short saved password, says what is wrong and does not save it', async () => {
    const { api } = stubBridge({ share: { getSettings: () => Promise.resolve(saved) } })
    await open()
    expect(screen.getByLabelText('Senha do Wi-Fi')).toHaveValue('123')
    expect(screen.getByText('A senha WPA precisa ter de 8 a 63 caracteres, sem acentos nem emoji.')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(screen.getByTestId('share-status')).toHaveTextContent('A senha WPA precisa ter de 8 a 63 caracteres, sem acentos nem emoji.')
    expect(api.share.saveSettings).not.toHaveBeenCalled()
  })

  it('fills the form from the Windows hotspot and saves it', async () => {
    const { api } = stubBridge({
      share: { getSettings: () => Promise.resolve(saved), readWindowsHotspot: () => Promise.resolve({ status: 'ok', ssid: 'Notebook 1234', password: 'senha-de-teste', active: true }) },
    })
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Usar Hotspot do Windows' }))
    await waitFor(() => expect(screen.getByLabelText('Nome do Wi-Fi (SSID)')).toHaveValue('Notebook 1234'))
    expect(screen.getByLabelText('Senha do Wi-Fi')).toHaveValue('senha-de-teste')
    expect(screen.getByLabelText('Rede oculta')).not.toBeChecked()
    expect(screen.getByTestId('hotspot-status')).toHaveTextContent('copiados do Hotspot do Windows. Clique em Salvar.')
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(api.share.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ wifi: { ssid: 'Notebook 1234', password: 'senha-de-teste', security: 'WPA', hidden: false } }))
    // Saved: the "click Salvar" notice goes back to the plain hint.
    await waitFor(() => expect(screen.getByTestId('hotspot-status')).toHaveTextContent('precisam ser iguais'))
  })

  it('locks the Wi-Fi fields while the hotspot is read, so nothing typed is overwritten', async () => {
    let answer!: (value: { status: 'ok'; ssid: string; password: string; active: boolean }) => void
    stubBridge({ share: { getSettings: () => Promise.resolve(saved), readWindowsHotspot: () => new Promise((resolve) => (answer = resolve)) } })
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Usar Hotspot do Windows' }))
    expect(screen.getByLabelText('Nome do Wi-Fi (SSID)')).toBeDisabled()
    expect(screen.getByLabelText('Senha do Wi-Fi')).toBeDisabled()
    // Salvar waits too: a save would unlock the fields before the late read lands on them.
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
    answer({ status: 'ok', ssid: 'Notebook 1234', password: 'senha-de-teste', active: true })
    await waitFor(() => expect(screen.getByLabelText('Nome do Wi-Fi (SSID)')).toBeEnabled())
    expect(screen.getByLabelText('Nome do Wi-Fi (SSID)')).toHaveValue('Notebook 1234')
  })

  it('warns when the hotspot is off, and keeps the form when it cannot be read', async () => {
    const { api } = stubBridge({ share: { getSettings: () => Promise.resolve(saved) } })
    await open()
    fireEvent.click(screen.getByRole('button', { name: 'Usar Hotspot do Windows' }))
    await waitFor(() => expect(screen.getByTestId('hotspot-status')).toHaveTextContent('Não foi possível ler o Hotspot do Windows'))
    expect(screen.getByLabelText('Nome do Wi-Fi (SSID)')).toHaveValue('evento')
    api.share.readWindowsHotspot.mockResolvedValueOnce({ status: 'ok', ssid: 'Notebook 1234', password: 'senha-de-teste', active: false })
    fireEvent.click(screen.getByRole('button', { name: 'Usar Hotspot do Windows' }))
    await waitFor(() => expect(screen.getByTestId('hotspot-status')).toHaveTextContent('está desligado'))
  })

  it('offers no hotspot button outside Windows', async () => {
    stubBridge()
    await open('Mozilla/5.0 (X11; Linux x86_64)')
    expect(screen.queryByRole('button', { name: 'Usar Hotspot do Windows' })).toBeNull()
  })
})

describe('EventGalleryQr (DESIGN §17)', () => {
  it('shows nothing without an event gallery link', () => {
    const { container } = render(<EventGalleryQr state={{ ...RUNNING, galleryUrl: null }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the gallery QR and the Wi-Fi QR beside it', () => {
    stubBridge()
    render(<EventGalleryQr state={RUNNING} />)
    expect(screen.getByText('Galeria do evento no celular')).toBeInTheDocument()
    expect(screen.getByTestId('event-gallery-qr-link')).toHaveAttribute('data-qr-text', RUNNING.galleryUrl)
    expect(screen.getByTestId('event-gallery-qr-wifi')).toHaveAttribute('data-qr-text', RUNNING.wifiQr)
  })

  it('leaves the Wi-Fi QR out with no SSID', () => {
    stubBridge()
    render(<EventGalleryQr state={{ ...RUNNING, ssid: '', wifiQr: null }} />)
    expect(screen.getByTestId('event-gallery-qr-link')).toBeInTheDocument()
    expect(screen.queryByTestId('event-gallery-qr-wifi')).toBeNull()
  })
})
