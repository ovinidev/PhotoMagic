import type { Page } from '@playwright/test'
import { expect } from './fixtures'

/** A port away from the default, so a dev instance on 8787 never collides with a test. */
export const E2E_SHARE_PORT = 18787

/**
 * `test.use` options for the offline photo download (DESIGN §17): the fake Windows hotspot that
 * `Tentar de novo` finds on loopback (`null`: it fails, as with the hotspot off), and a test port
 * away from a dev instance. CI machines have no hotspot.
 */
export function shareE2E(hotspot: { ssid: string; password: string } | null = { ssid: 'FotoMagica', password: 'festa2026' }) {
  return {
    appEnv: hotspot ? { FOTOMAGICA_FAKE_HOTSPOT: JSON.stringify(hotspot) } : {},
    appConfig: { share: { enabled: false, port: E2E_SHARE_PORT, hostOverride: '', wifi: { ssid: '', password: '', security: 'WPA', hidden: false } } },
  }
}

/** Turns the photo download on from the laptop card, then syncs the hotspot with `Tentar de novo`. */
export async function enableShare(operatorWindow: Page): Promise<void> {
  await operatorWindow.getByTestId('share-settings').getByRole('button', { name: 'Configurar' }).click()
  const panel = operatorWindow.getByTestId('share-settings-panel')
  await panel.getByLabel('Mostrar QR code para baixar a foto').check()
  await panel.getByRole('button', { name: 'Tentar de novo' }).click()
  await expect(panel.getByTestId('share-status')).toContainText('Funcionando em')
  await expect(panel.getByLabel('Mostrar QR code para baixar a foto')).toBeChecked()
  await panel.getByRole('button', { name: 'Fechar' }).click()
  await expect(panel).toHaveCount(0)
}
