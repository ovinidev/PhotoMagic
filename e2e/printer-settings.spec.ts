import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from './fixtures'
import { PRINT_TIMEOUT, simulatedTickets, startEvent, takePhotos } from './event'

test.describe('printer screen (DESIGN §10)', () => {
  test('reads the saved Windows preferences and prints using them as-is', async ({ app, operatorWindow, dirs }) => {
    const card = operatorWindow.getByTestId('printer-settings')
    await expect(card.getByTestId('printer-settings-status')).toContainText('Impressora pronta')
    await card.getByRole('button', { name: 'Configurar' }).click()
    const panel = operatorWindow.getByRole('dialog', { name: 'Impressora' })
    await expect(panel.getByTestId('printer-report-queue')).toHaveText('DS-RX1 (simulada)')
    await expect(panel.getByTestId('printer-report-paper')).toHaveText('(6x4)')
    await expect(panel.getByTestId('printer-report-cut')).toHaveText('Desativado')
    await panel.getByRole('button', { name: 'Fechar' }).click()

    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await takePhotos(tv, 3)
    await tv.getByRole('button', { name: 'Imprimir' }).click()
    await expect(tv.getByTestId('print-screen')).toHaveAttribute('data-phase', 'printed', { timeout: PRINT_TIMEOUT })
    const [ticket] = await simulatedTickets(dirs.userData)
    expect(ticket).toMatchObject({ copies: 1 })
  })

  test('writes startup diagnostics to print.log, shows not-found guidance, and downloads unified printer + QR logs', async ({ app, operatorWindow, dirs }) => {
    // Startup wrote the diagnostic header to userData/logs/print.log.
    const logPath = join(dirs.userData, 'logs', 'print.log')
    await expect.poll(async () => readFile(logPath, 'utf8').catch(() => '')).toContain('startup ')
    const logContent = await readFile(logPath, 'utf8')
    expect(logContent).toContain('"matchRule":"/DS-RX1/i"')

    // Switch simulated printer to not-found and open the printer panel.
    await app.evaluate(() => {
      const hook = (globalThis as { __fotomagicaE2E?: { setPrinter: (next: { status: string }) => void } }).__fotomagicaE2E
      hook?.setPrinter({ status: 'not-found' })
    })
    await operatorWindow.getByTestId('printer-settings').getByRole('button', { name: 'Configurar' }).click()
    const panel = operatorWindow.getByRole('dialog', { name: 'Impressora' })
    await expect(panel.getByTestId('printer-not-found-help')).toContainText('Baixar logs')
    await expect(panel.getByTestId('printer-open-logs')).toHaveCount(0)
    await panel.getByRole('button', { name: 'Fechar' }).click()

    // Clicking the unified "Baixar logs" button in the header writes a bundle with both printer and QR logs.
    await operatorWindow.getByTestId('download-logs-button').click()
    await expect(operatorWindow.getByTestId('download-logs-notice')).toContainText('Logs salvos')
    const bundlePath = join(dirs.userData, 'logs', 'fotomagica-logs.txt')
    const bundle = await readFile(bundlePath, 'utf8')
    expect(bundle).toContain('--- Impressora (print.log) ---')
    expect(bundle).toContain('"matchRule":"/DS-RX1/i"')
    expect(bundle).toContain('--- QR code (qr.log) ---')
  })
})