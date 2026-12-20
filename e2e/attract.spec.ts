import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { PRINT_TIMEOUT, startEvent, takePhotos } from './event'

/** The attract screen's idle time (`ATTRACT_IDLE_MS`), skipped with Playwright's fake clock. */
const IDLE_MS = 10 * 60_000

/** Fakes the TV's timers from now on and touches the screen, so the idle count restarts on the fake clock. */
async function fakeIdleClock(tv: Page): Promise<void> {
  await tv.clock.install()
  await tv.evaluate(() => window.dispatchEvent(new Event('pointerdown')))
}

async function goIdle(tv: Page): Promise<void> {
  await tv.clock.fastForward(IDLE_MS)
}

test.describe('attract screen', () => {
  test('DESIGN §14 an idle fresh round shows the brand art and a tap returns to the camera', async ({ app, operatorWindow }) => {
    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await fakeIdleClock(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
    await goIdle(tv)
    const attract = tv.getByRole('button', { name: 'Toque para começar' })
    await expect(attract).toBeVisible()
    await expect(tv.getByTestId('attract-brand')).toBeVisible()
    expect(await tv.getByTestId('attract-cta').evaluate((node) => getComputedStyle(node).animationName)).toBe('none')

    await attract.click()
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
    // The round is untouched: the camera is live and still at 1/3.
    await expect(tv.getByTestId('camera-view')).toHaveAttribute('data-camera-state', 'live')
    await expect(tv.getByTestId('photo-counter')).toHaveText('1/3')
  })

  test('DESIGN §14 after a print the attract screen shows the event montage', async ({ app, operatorWindow }) => {
    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await takePhotos(tv, 3)
    await tv.getByRole('button', { name: 'Imprimir' }).click()
    await expect(tv.getByTestId('print-screen')).toHaveAttribute('data-phase', 'printed', { timeout: PRINT_TIMEOUT })
    await tv.getByRole('button', { name: 'Nova rodada' }).click()
    await expect(tv.getByTestId('photo-counter')).toHaveText('1/3')

    await fakeIdleClock(tv)
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toBeVisible()
    await expect(tv.getByTestId('attract-slide')).toHaveCount(1)
    await expect(tv.getByAltText('Montagem recente do evento')).toBeVisible()
  })

  test('DESIGN §14 Ilimitado on the laptop home screen keeps the TV on the camera', async ({ app, operatorWindow }) => {
    await operatorWindow.getByLabel('Tela de descanso').selectOption('null')
    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await fakeIdleClock(tv)
    await goIdle(tv)
    await expect(tv.getByTestId('camera-view')).toBeVisible()
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
  })

  test('DESIGN §14 a round in progress never shows the attract screen', async ({ app, operatorWindow }) => {
    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await takePhotos(tv, 1)
    await fakeIdleClock(tv)
    await goIdle(tv)
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
  })

  test('laptop Tirar foto dismisses the attract screen before countdown and capture', async ({ app, operatorWindow }) => {
    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await operatorWindow.getByLabel('Timer').selectOption('5')
    await fakeIdleClock(tv)
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toBeVisible()

    await operatorWindow.getByRole('button', { name: 'Tirar foto' }).click()
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
    await expect(tv.getByTestId('countdown')).toHaveText('5')
    await expect(operatorWindow.getByLabel('Timer')).toBeDisabled()
    await expect(operatorWindow.getByRole('button', { name: 'Tirar foto' })).toBeDisabled()
  })

  test('pauses the attract idle timer while any TV overlay is open and resumes once closed', async ({ app, operatorWindow, dirs }) => {
    const folder = join(dirs.desktop, 'Foto mágica', 'Festa')
    mkdirSync(folder, { recursive: true })
    const jpeg = await sharp({ create: { width: 1844, height: 1240, channels: 3, background: '#335577' } }).jpeg().toBuffer()
    writeFileSync(join(folder, '20-00-00.jpg'), jpeg)

    const tv = await startEvent(app, operatorWindow, { name: 'Festa', template: null })
    await expect(tv.getByTestId('tv-gallery-thumb').getByTestId('gallery-thumb')).toBeVisible()
    await fakeIdleClock(tv)

    // 1. WebcamPanel overlay open: attract must not activate after idle.
    await tv.getByRole('button', { name: 'Ajustes da webcam' }).click()
    await expect(tv.getByRole('dialog', { name: 'Ajustes da webcam' })).toBeVisible()
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)
    await tv.getByRole('dialog', { name: 'Ajustes da webcam' }).getByRole('button', { name: 'Fechar' }).click()
    await expect(tv.getByRole('dialog', { name: 'Ajustes da webcam' })).toHaveCount(0)

    // 2. TvGallery overlay open: attract must not activate after idle.
    await tv.getByRole('button', { name: 'Abrir a galeria' }).click()
    const tvGallery = tv.getByRole('dialog', { name: 'Galeria' })
    await expect(tvGallery).toBeVisible()
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)

    // 3. GalleryViewer overlay open: attract must not activate after idle.
    await tvGallery.getByRole('button', { name: 'Abrir a montagem 20-00-00.jpg' }).click()
    const viewer = tv.getByRole('dialog', { name: '20-00-00.jpg' })
    await expect(viewer).toBeVisible()
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)

    // Closing GalleryViewer returns to TvGallery: attract stays paused.
    await viewer.getByRole('button', { name: 'Voltar' }).click()
    await expect(viewer).toHaveCount(0)
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toHaveCount(0)

    // Closing TvGallery returns to live camera: attract resumes and shows after a fresh idle stretch.
    await tvGallery.getByRole('button', { name: 'Fechar' }).click()
    await expect(tvGallery).toHaveCount(0)
    await goIdle(tv)
    await expect(tv.getByTestId('attract-screen')).toBeVisible()
  })
})
