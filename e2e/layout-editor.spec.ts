import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { PHOTO_TIMEOUT, PRINT_TIMEOUT, simulatedTickets, closeLayoutEditor, layoutEditor, validTemplate } from './event'

const SHEET_WIDTH = 1844

/** Imports a valid template; the editor opens on its own. */
async function importTemplate(operatorWindow: Page): Promise<Locator> {
  await operatorWindow.getByTestId('template-input').setInputFiles(await validTemplate())
  const editor = layoutEditor(operatorWindow)
  await expect(editor).toBeVisible()
  await expect(editor.getByAltText('Template', { exact: true })).toBeVisible()
  return editor
}

/** Screen pixels per sheet pixel, and the sheet's on-screen origin. */
async function sheetScale(editor: Locator) {
  const box = (await editor.getByTestId('layout-sheet').boundingBox())!
  return { ...box, scale: box.width / SHEET_WIDTH }
}

async function center(locator: Locator) {
  const box = (await locator.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const readConfig = (userData: string) => readFileSync(join(userData, 'config.json'), 'utf8')
const numberOf = async (field: Locator) => Number(await field.inputValue())

test.describe('layout editor (RF03)', () => {
  test('RF03 importing the template opens the editor with the five 2-strip cards', async ({ operatorWindow }) => {
    const editor = await importTemplate(operatorWindow)
    const cards = editor.getByRole('button', { name: /^(Cima|Baixo) \d, foto \d$/ })
    await expect(cards).toHaveText(['1', '2', '3', '1', '2'])
    await expect(editor.getByLabel('Ângulo de Cima 3')).toHaveValue('270')
    await expect(editor.getByLabel('Esquerda de Baixo 2')).toHaveValue('708')
    await expect(editor.getByTestId('cut-line')).toBeVisible()
    // The cut line is a solid white stroke with a dark outline, crisp on dark and light templates.
    const strokeStyle = () =>
      editor.getByTestId('cut-line-stroke').evaluate((node) => {
        const style = getComputedStyle(node)
        return { color: style.borderTopColor, fill: style.backgroundColor, style: style.borderTopStyle, width: style.borderTopWidth, shadow: style.boxShadow, height: node.getBoundingClientRect().height }
      })
    const stroke = await strokeStyle()
    expect(stroke).toMatchObject({ color: 'rgb(255, 255, 255)', fill: 'rgb(255, 255, 255)', style: 'solid', width: '2px', height: 2 })
    expect(stroke.shadow).toMatch(/rgba\(0, 0, 0, 0\.8\) 0px 0px 0px 1px$/)
    // High contrast drops the shadow but keeps the border, repainted in the system text color.
    await operatorWindow.emulateMedia({ forcedColors: 'active' })
    const forced = await strokeStyle()
    expect(forced).toMatchObject({ style: 'solid', width: '2px' })
    expect(forced.color).not.toBe('rgba(0, 0, 0, 0)')
    expect(forced.shadow).toBe('none')
    await operatorWindow.emulateMedia({ forcedColors: 'none' })
    const label = editor.getByTestId('cut-line').getByText('Linha de corte')
    await expect(label).toBeVisible()
    await expect(label).toHaveCSS('color', 'rgb(255, 255, 255)')
    // Every card stands (Angle 270), top and bottom, with its number upright; Baixo 1's gray box lies.
    const top1 = (await editor.getByTestId('slot-card-top-1').boundingBox())!
    const bottom1 = (await editor.getByTestId('slot-card-bottom-1').boundingBox())!
    const bottomBox = (await editor.getByTestId('fixed-box-bottom-1').boundingBox())!
    expect(top1.height).toBeGreaterThan(top1.width)
    expect(bottom1.height).toBeGreaterThan(bottom1.width)
    expect(bottomBox.width).toBeGreaterThan(bottomBox.height)
    await expect(editor.getByLabel('Ângulo de Baixo 1')).toHaveValue('270')
  })

  test('RF03 updates Left and Top live during a drag and writes once on release', async ({ operatorWindow, dirs }) => {
    const editor = await importTemplate(operatorWindow)
    const { scale } = await sheetScale(editor)
    const left = editor.getByLabel('Esquerda de Baixo 1')
    const top = editor.getByLabel('Topo de Baixo 1')
    const start = await center(editor.getByTestId('slot-card-bottom-1'))
    const before = readConfig(dirs.userData)

    await operatorWindow.mouse.move(start.x, start.y)
    await operatorWindow.mouse.down()
    // 30 px right and 40 px up on the sheet, in a few steps: Left ≈ 92, Top ≈ 693, clear of snap targets.
    await operatorWindow.mouse.move(start.x + 30 * scale, start.y - 40 * scale, { steps: 8 })
    await expect.poll(() => numberOf(left)).toBeGreaterThan(86)
    expect(Math.abs((await numberOf(left)) - 92)).toBeLessThanOrEqual(3)
    expect(Math.abs((await numberOf(top)) - 693)).toBeLessThanOrEqual(3)
    expect(readConfig(dirs.userData)).toBe(before)

    await operatorWindow.mouse.up()
    await expect(editor.getByTestId('layout-save-state')).toHaveText('Salvo')
    const saved = JSON.parse(readConfig(dirs.userData)).layouts['two-strips'].find((slot: { id: string }) => slot.id === 'bottom-1')
    expect(saved.left).toBe(await numberOf(left))
    expect(saved.top).toBe(await numberOf(top))
  })

  test('RF03 snaps to the sheet edge at 6 px, and not with Alt held', async ({ operatorWindow }) => {
    const editor = await importTemplate(operatorWindow)
    const { scale } = await sheetScale(editor)
    const left = editor.getByLabel('Esquerda de Baixo 1')
    const start = await center(editor.getByTestId('slot-card-bottom-1'))
    await operatorWindow.mouse.move(start.x, start.y)
    await operatorWindow.mouse.down()
    // Baixo 1 stands at Angle 270 (402 wide on screen, Left 62 unturned): its visible left edge is at
    // 162, so 156 px left puts it 6 px from the sheet edge. Snapped there, Left is -100.
    await operatorWindow.mouse.move(start.x - 156 * scale, start.y, { steps: 6 })
    await expect(left).toHaveValue('-100')
    await operatorWindow.keyboard.down('Alt')
    await operatorWindow.mouse.move(start.x - 156 * scale, start.y + 1)
    await expect.poll(() => numberOf(left)).toBeGreaterThan(-98)
    expect(Math.abs((await numberOf(left)) + 94)).toBeLessThanOrEqual(3)
    await operatorWindow.mouse.up()
    await operatorWindow.keyboard.up('Alt')
  })

  test('RF03 updates Angle live during a rotation and Width/Height during a resize', async ({ operatorWindow }) => {
    const editor = await importTemplate(operatorWindow)
    const { scale } = await sheetScale(editor)
    const card = editor.getByTestId('slot-card-bottom-1')
    await card.click()
    // The sheet fits the window after the editor opens; on a loaded run it can still be resizing here,
    // so read the card only once two reads in a row agree.
    let middle = await center(card)
    await expect
      .poll(async () => {
        const next = await center(card)
        const settled = Math.abs(next.x - middle.x) < 0.5 && Math.abs(next.y - middle.y) < 0.5
        middle = next
        return settled
      })
      .toBe(true)

    const knob = await center(editor.getByTestId('handle-rotate'))
    await operatorWindow.mouse.move(knob.x, knob.y)
    await operatorWindow.mouse.down()
    // Pointer straight left of the center: the handle points at 90°.
    await operatorWindow.mouse.move(middle.x - 200 * scale, middle.y + 2, { steps: 6 })
    await expect(editor.getByLabel('Ângulo de Baixo 1')).toHaveValue('90')
    await operatorWindow.mouse.move(middle.x, middle.y + 200 * scale, { steps: 6 })
    await expect(editor.getByLabel('Ângulo de Baixo 1')).toHaveValue('0')
    await operatorWindow.mouse.up()

    const corner = await center(editor.getByTestId('handle-se'))
    await operatorWindow.mouse.move(corner.x, corner.y)
    await operatorWindow.mouse.down()
    await operatorWindow.mouse.move(corner.x - 30 * scale, corner.y - 30 * scale, { steps: 6 })
    await expect.poll(() => numberOf(editor.getByLabel('Largura de Baixo 1'))).toBeLessThan(590)
    expect(await numberOf(editor.getByLabel('Altura de Baixo 1'))).toBeLessThan(392)
    await operatorWindow.mouse.up()
  })

  test('RF03 a number typed in the panel moves the card', async ({ operatorWindow }) => {
    const editor = await importTemplate(operatorWindow)
    const { x, scale } = await sheetScale(editor)
    const card = editor.getByTestId('slot-card-bottom-1')
    await editor.getByLabel('Esquerda de Baixo 1').fill('1000')
    await editor.getByLabel('Esquerda de Baixo 1').press('Enter')
    // The card stands (Angle 270): its visible left edge is 100 px right of its unturned Left.
    await expect.poll(async () => Math.round(((await card.boundingBox())!.x - x) / scale)).toBeGreaterThan(1095)
    expect(Math.abs(((await card.boundingBox())!.x - x) / scale - 1100)).toBeLessThan(5)
    await expect(editor.getByTestId('layout-save-state')).toHaveText('Salvo')
  })

  test('RF03 hides both uses of image 2 and prints after two shots including a retake', async ({ app, operatorWindow, dirs }) => {
    const editor = await importTemplate(operatorWindow)
    await editor.screenshot({ path: test.info().outputPath('three-photos.png') })
    await editor.getByRole('button', { name: 'Ocultar Cima 2' }).click()
    await editor.getByRole('button', { name: 'Ocultar Quadro cinza Baixo 2' }).click()
    await expect(editor.getByRole('button', { name: 'Ocultar Cima 3' })).toBeEnabled()
    await editor.screenshot({ path: test.info().outputPath('two-photos.png') })
    await closeLayoutEditor(operatorWindow)
    await operatorWindow.getByRole('button', { name: 'Editar posições das fotos' }).click()
    await expect(editor.getByTestId('fixed-box-top-2')).toHaveCount(0)
    await expect(editor.getByLabel('Imagem de Cima 2')).toHaveValue('2')
    await closeLayoutEditor(operatorWindow)

    await operatorWindow.getByLabel('Nome do evento').fill('Festa')
    const opened = app.waitForEvent('window')
    await operatorWindow.getByRole('button', { name: 'Iniciar evento' }).click()
    const tv = await opened
    const counter = tv.getByTestId('photo-counter')
    const shutter = tv.getByRole('button', { name: 'Tirar foto' })
    await expect(counter).toHaveText('1/2')
    await shutter.click()
    await expect(counter).toHaveText('2/2', { timeout: PHOTO_TIMEOUT })
    await tv.getByTestId('hidden-retake').click()
    await expect(counter).toHaveText('1/2')
    await shutter.click()
    await expect(operatorWindow.getByTestId('round-status')).toHaveText('Foto 2/2', { timeout: PHOTO_TIMEOUT })
    await shutter.click()
    await expect(tv.getByTestId('print-screen')).toBeVisible({ timeout: PHOTO_TIMEOUT })
    await expect(operatorWindow.getByTestId('round-status')).toContainText('As 2 fotos')
    await expect(operatorWindow.getByRole('button', { name: 'Enquadrar Cima 3' })).toBeVisible()
    await expect(operatorWindow.getByRole('button', { name: 'Enquadrar Cima 2' })).toHaveCount(0)
    await tv.getByRole('button', { name: 'Imprimir' }).click()
    await expect.poll(() => simulatedTickets(dirs.userData), { timeout: PRINT_TIMEOUT }).toHaveLength(1)
  })

  test('RF03 reviews, retakes and prints one shot when only image 3 stays visible', async ({ app, operatorWindow, dirs }) => {
    const editor = await importTemplate(operatorWindow)
    for (const label of ['Cima 1', 'Cima 2', 'Baixo 1', 'Baixo 2']) {
      await editor.getByRole('button', { name: `Ocultar ${label}`, exact: true }).click()
    }
    await expect(editor.getByRole('button', { name: 'Ocultar Cima 3' })).toBeDisabled()
    await editor.screenshot({ path: test.info().outputPath('one-photo.png') })
    await closeLayoutEditor(operatorWindow)
    await operatorWindow.getByLabel('Nome do evento').fill('Festa')
    const opened = app.waitForEvent('window')
    await operatorWindow.getByRole('button', { name: 'Iniciar evento' }).click()
    const tv = await opened
    const counter = tv.getByTestId('photo-counter')
    const shutter = tv.getByRole('button', { name: 'Tirar foto' })
    await expect(counter).toHaveText('1/1')
    await shutter.click()
    await expect(tv.getByTestId('print-screen')).toBeVisible({ timeout: PHOTO_TIMEOUT })
    await expect(operatorWindow.getByTestId('round-status')).toContainText('A foto está pronta.')
    await tv.getByRole('button', { name: 'Cancelar' }).click()
    await expect(counter).toHaveText('1/1')
    await shutter.click()
    await expect(tv.getByTestId('print-screen')).toBeVisible({ timeout: PHOTO_TIMEOUT })
    await expect(operatorWindow.getByRole('button', { name: 'Enquadrar Cima 3' })).toBeVisible()
    await expect(operatorWindow.getByRole('button', { name: 'Enquadrar Cima 1' })).toHaveCount(0)
    await tv.getByRole('button', { name: 'Imprimir' }).click()
    await expect.poll(() => simulatedTickets(dirs.userData), { timeout: PRINT_TIMEOUT }).toHaveLength(1)
  })

  test('RF03 keeps an edited layout across a restart, and the event uses it', async ({ operatorWindow, dirs, relaunch }) => {
    let editor = await importTemplate(operatorWindow)
    await editor.getByLabel('Esquerda de Baixo 1').fill('90')
    await editor.getByLabel('Esquerda de Baixo 1').press('Enter')
    await editor.getByLabel('Imagem de Cima 3').selectOption('Nenhuma')
    await expect(editor.getByTestId('layout-save-state')).toHaveText('Salvo')
    const saved = JSON.parse(readConfig(dirs.userData)).layouts
    expect(saved['two-strips'].find((slot: { id: string }) => slot.id === 'bottom-1').left).toBe(90)

    const next = await relaunch()
    await next.operatorWindow.getByRole('button', { name: 'Editar posições das fotos' }).click()
    editor = layoutEditor(next.operatorWindow)
    await expect(editor.getByLabel('Esquerda de Baixo 1')).toHaveValue('90')
    await expect(editor.getByRole('button', { name: 'Cima 3, sem foto' })).toBeVisible()
    await closeLayoutEditor(next.operatorWindow)

    // The event takes the edited layout.
    await next.operatorWindow.getByLabel('Nome do evento').fill('Festa')
    await expect(next.operatorWindow.getByTestId('template-preview')).toBeVisible()
    const opened = next.app.waitForEvent('window')
    await next.operatorWindow.getByRole('button', { name: 'Iniciar evento' }).click()
    await opened
    // The TV window opens before main creates the folder and starts the session, so wait for the state.
    await expect.poll(async () => (await next.operatorWindow.evaluate(() => window.fotomagica.session.getState())).kind).toBe('event')
    const state = await next.operatorWindow.evaluate(() => window.fotomagica.session.getState())
    expect(state.kind).toBe('event')
    if (state.kind !== 'event') return
    expect(state.slots.find((slot) => slot.id === 'bottom-1')?.left).toBe(90)
    expect(state.slots.find((slot) => slot.id === 'top-3')?.photo).toBeNull()
    // No editor while the event runs (PRD §6.3).
    await expect(next.operatorWindow.getByRole('button', { name: /Editar posições das fotos/ })).toHaveCount(0)
  })
})
