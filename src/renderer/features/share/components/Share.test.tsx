import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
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

  it("saves the switch at once over main's current settings", async () => {
    const saved = { ...defaultShareSettings(), port: 9000, wifi: { ssid: 'Festa', password: 'senha-de-teste', security: 'WPA' as const, hidden: false } }
    const { api } = stubBridge({ share: { getSettings: () => Promise.resolve(saved), saveSettings: () => Promise.resolve(RUNNING) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    expect(screen.getByTestId('share-status')).toHaveTextContent('Desligado')
    fireEvent.click(screen.getByLabelText('Mostrar QR code para baixar a foto'))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa'))
    expect(api.share.saveSettings).toHaveBeenCalledWith({ ...saved, enabled: true })
    expect(screen.getByLabelText('Mostrar QR code para baixar a foto')).toBeChecked()
  })

  it('says so when the switch could not be saved', async () => {
    stubBridge({ share: { saveSettings: () => Promise.reject(new Error('refused')) } })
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
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeDisabled()
    await act(async () => answer(RUNNING))
    expect(screen.getByTestId('share-status')).toHaveTextContent('Funcionando em Festa')
    expect(api.share.syncHotspot).toHaveBeenCalledTimes(1)
  })

  it('Tentar de novo shows the failure again when the hotspot still does not turn on', async () => {
    stubBridge({ share: { getState: () => Promise.resolve(RUNNING), syncHotspot: () => Promise.reject(new Error('powershell')) } })
    render(<ShareSettingsCard />)
    await screen.findByTestId('share-status')
    openDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() => expect(screen.getByTestId('share-status')).toHaveTextContent('Ligue o Hotspot móvel nas Configurações do Windows'))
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
