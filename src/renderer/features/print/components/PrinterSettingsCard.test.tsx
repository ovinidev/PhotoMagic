import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { stubBridge } from '@renderer/test/bridge'
import { PrinterSettingsCard } from './PrinterSettingsCard'

describe('PrinterSettingsCard (printer screen)', () => {
  it('shows the printer state in one row', async () => {
    stubBridge()
    render(<PrinterSettingsCard />)
    await waitFor(() => expect(screen.getByTestId('printer-settings-status')).toHaveTextContent('Impressora pronta'))
  })

  it('opening Configurar reads the printer once and shows its saved Windows preferences, changing nothing', async () => {
    const { api } = stubBridge()
    render(<PrinterSettingsCard />)
    await userEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    const panel = screen.getByRole('dialog', { name: 'Impressora' })
    expect(await within(panel).findByTestId('printer-report-queue')).toHaveTextContent('DS-RX1')
    expect(within(panel).getByTestId('printer-report-paper')).toHaveTextContent('(6x4)')
    expect(within(panel).getByTestId('printer-report-orientation')).toHaveTextContent('Retrato')
    expect(within(panel).getByTestId('printer-report-cut')).toHaveTextContent('Desativado')
    expect(api.printer.inspect).toHaveBeenCalledTimes(1)
    await userEvent.click(within(panel).getByRole('button', { name: 'Ler impressora' }))
    await waitFor(() => expect(api.printer.inspect).toHaveBeenCalledTimes(2))
  })

  it('reports a printer that could not be read, hides stale preferences, points to the logs button, and opens the logs folder', async () => {
    const { api } = stubBridge({
      printer: {
        inspect: () => Promise.resolve({ queue: null, preferences: null, detail: 'Nenhuma impressora com DS-RX1 no nome.' }),
      },
    })
    render(<PrinterSettingsCard />)
    await userEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    expect(await screen.findByTestId('printer-disconnected')).toHaveTextContent('Impressora não conectada')
    expect(screen.queryByTestId('printer-report-queue')).not.toBeInTheDocument()
    expect(screen.queryByTestId('printer-report-paper')).not.toBeInTheDocument()
    expect(screen.getByTestId('printer-not-found-help')).toHaveTextContent('Pasta de diagnóstico')
    expect(screen.getByTestId('printer-not-found-help')).toHaveTextContent('print.log')
    expect(screen.getByText(/Detalhe técnico: Nenhuma impressora/)).toBeInTheDocument()

    await userEvent.click(screen.getByTestId('printer-open-logs'))
    expect(api.printer.openLogs).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('printer-logs-notice')).toHaveTextContent('print.log')
  })

  it('shows Impressora não conectada and hides stale preferences when printer status is offline', async () => {
    const { api } = stubBridge({
      printer: {
        getStatus: () => Promise.resolve({ kind: 'offline' }),
        inspect: () => Promise.resolve({ queue: null, preferences: null, detail: 'Impressora DS-RX1 está desconectada ou offline.' }),
      },
    })
    render(<PrinterSettingsCard />)
    await userEvent.click(await screen.findByRole('button', { name: 'Configurar' }))
    const panel = screen.getByRole('dialog', { name: 'Impressora' })
    expect(await within(panel).findByTestId('printer-disconnected')).toHaveTextContent('Impressora não conectada')
    expect(within(panel).queryByTestId('printer-report-paper')).not.toBeInTheDocument()
    expect(within(panel).queryByTestId('printer-report-orientation')).not.toBeInTheDocument()
    expect(within(panel).queryByTestId('printer-report-cut')).not.toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Ler impressora' }))
    await waitFor(() => expect(api.printer.inspect).toHaveBeenCalledTimes(2))
  })
})