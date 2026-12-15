import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { stubBridge } from '@renderer/test/bridge'
import type { GalleryReprintResult } from '@shared/ipc'
import { GalleryPanel } from './GalleryPanel'
import { GalleryViewer } from './GalleryViewer'

describe('GalleryPanel (RF14)', () => {
  it('closes the menu first and returns focus to the montage after Escape', async () => {
    stubBridge({ gallery: { list: () => Promise.resolve({ fileNames: ['21-45-08.jpg'] }) } })
    render(<GalleryPanel />)
    const opener = await screen.findByRole('button', { name: 'Abrir a montagem 21-45-08.jpg' })
    await userEvent.click(opener)
    const menu = screen.getByRole('button', { name: 'Mais opções' })
    await userEvent.click(menu)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(menu).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
  })

  it('shows the empty state', async () => {
    stubBridge()
    render(<GalleryPanel />)
    expect(await screen.findByText('Nenhuma montagem ainda')).toBeInTheDocument()
  })

  it('lists the montages, reloads on gallery:changed, and reprints one from the menu', async () => {
    const { api, pushGallery } = stubBridge({ gallery: { list: () => Promise.resolve({ fileNames: ['21-45-08.jpg'] }) } })
    render(<GalleryPanel />)
    expect(await screen.findByRole('button', { name: 'Abrir a montagem 21-45-08.jpg' })).toBeInTheDocument()

    api.gallery.list.mockResolvedValue({ fileNames: ['21-50-00.jpg', '21-45-08.jpg'] })
    pushGallery()
    expect(await screen.findByRole('button', { name: 'Abrir a montagem 21-50-00.jpg' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Abrir a montagem 21-45-08.jpg' }))
    expect(screen.getByRole('dialog', { name: '21-45-08.jpg' })).toBeInTheDocument()
    expect(api.gallery.get).toHaveBeenCalledWith({ fileName: '21-45-08.jpg', size: 'full' })
    await userEvent.click(screen.getByRole('button', { name: 'Mais opções' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Imprimir novamente' }))
    expect(api.gallery.reprint).toHaveBeenCalledWith('21-45-08.jpg')
    await waitFor(() => expect(screen.getByTestId('gallery-reprint-status')).toHaveTextContent('Montagem enviada para a impressora'))
  })

  it('names the printer failure of a reprint', async () => {
    stubBridge({
      gallery: {
        list: () => Promise.resolve({ fileNames: ['21-45-08.jpg'] }),
        reprint: () => Promise.resolve({ ok: false as const, reason: 'no-paper' as const, detail: '' }),
      },
    })
    render(<GalleryPanel />)
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir a montagem 21-45-08.jpg' }))
    await userEvent.click(screen.getByRole('button', { name: 'Mais opções' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Imprimir novamente' }))
    await waitFor(() => expect(screen.getByTestId('gallery-reprint-status')).toHaveTextContent('Impressora sem papel'))
  })

  it.each(['laptop', 'tv'] as const)('disables reprint controls on %s while a reprint is in flight', async (surface) => {
    let finishReprint!: (result: GalleryReprintResult) => void
    const { api } = stubBridge({
      gallery: {
        reprint: () =>
          new Promise<GalleryReprintResult>((resolve) => {
            finishReprint = resolve
          }),
      },
    })
    render(<GalleryViewer fileName="21-45-08.jpg" surface={surface} onClose={() => {}} />)

    const menuButton = screen.getByRole('button', { name: 'Mais opções' })
    await userEvent.click(menuButton)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Imprimir novamente' }))

    expect(api.gallery.reprint).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('gallery-reprint-status')).toHaveTextContent('Enviando para a impressora…')
    expect(menuButton).toBeDisabled()
    expect(screen.queryByRole('menuitem', { name: 'Imprimir novamente' })).toBeNull()

    finishReprint({ ok: true })
    await waitFor(() => expect(screen.getByTestId('gallery-reprint-status')).toHaveTextContent('Montagem enviada para a impressora'))
    expect(menuButton).toBeEnabled()
  })

  it('shows the busy message when another print is already in flight', async () => {
    stubBridge({
      gallery: {
        reprint: () => Promise.resolve({ ok: false as const, reason: 'busy' as const, detail: '' }),
      },
    })
    render(<GalleryViewer fileName="21-45-08.jpg" surface="tv" onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Mais opções' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Imprimir novamente' }))
    await waitFor(() => expect(screen.getByTestId('gallery-reprint-status')).toHaveTextContent('Já existe uma impressão em andamento.'))
  })

  it('renders the download QR code when the gallery share link is available', async () => {
    stubBridge({
      gallery: {
        getShare: () => Promise.resolve({ url: 'http://192.168.137.1:4820/p/tok123', wifiQr: 'WIFI:S:Festa;;', ssid: 'Festa', reason: 'ok' as const }),
      },
    })
    render(<GalleryViewer fileName="21-45-08.jpg" surface="tv" onClose={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('gallery-qr-link')).toBeInTheDocument())
    expect(screen.getByTestId('gallery-qr-wifi')).toBeInTheDocument()
  })

  it('shows a clear fallback state when the QR link is unavailable', async () => {
    stubBridge({
      gallery: {
        getShare: () => Promise.resolve({ url: null, wifiQr: null, ssid: '', reason: 'server-off' as const }),
      },
    })
    render(<GalleryViewer fileName="21-45-08.jpg" surface="laptop" onClose={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('gallery-qr-fallback')).toHaveTextContent('QR code desativado nas configurações.'))
    expect(screen.queryByTestId('gallery-qr-link')).toBeNull()
  })
})
