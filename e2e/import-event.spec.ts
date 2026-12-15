import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from './fixtures'

test.describe('import event folder', () => {
  test('reopens an event ended before its first photo', async ({ app, operatorWindow, dirs }) => {
    const folder = join(dirs.desktop, 'Foto mágica', 'Festa')
    expect(await operatorWindow.evaluate(() => window.fotomagica.event.start({ name: 'Festa' }))).toMatchObject({ ok: true })
    await operatorWindow.evaluate(() => window.fotomagica.event.end())

    await app.evaluate(({ dialog }, targetFolder) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [targetFolder] })) as typeof dialog.showOpenDialog
    }, folder)

    expect(await operatorWindow.evaluate(() => window.fotomagica.event.import())).toMatchObject({
      ok: true,
      session: { kind: 'event', name: 'Festa' },
    })
  })

  test('opens folder picker on Desktop/Foto mágica and resumes an existing event folder', async ({ app, operatorWindow, dirs }) => {
    const folder = join(dirs.desktop, 'Foto mágica', 'Festa Importada')
    mkdirSync(folder, { recursive: true })
    const jpeg = await sharp({ create: { width: 1844, height: 1240, channels: 3, background: '#335577' } }).jpeg().toBuffer()
    writeFileSync(join(folder, '20-00-00.jpg'), jpeg)

    await app.evaluate(({ dialog }, targetFolder) => {
      const store = globalThis as { __lastOpenDialogDefaultPath?: string | undefined }
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        const options = (args.length === 2 ? args[1] : args[0]) as { defaultPath?: string } | undefined
        store.__lastOpenDialogDefaultPath = options?.defaultPath
        return { canceled: false, filePaths: [targetFolder] }
      }) as typeof dialog.showOpenDialog
    }, folder)

    const importButton = operatorWindow.getByRole('button', { name: 'Importar evento' })
    await expect(importButton).toBeEnabled()
    await importButton.click()

    await expect.poll(async () => (await operatorWindow.evaluate(() => window.fotomagica.session.getState())).kind).toBe('event')
    const state = await operatorWindow.evaluate(() => window.fotomagica.session.getState())
    expect(state.kind).toBe('event')
    if (state.kind === 'event') {
      expect(state.name).toBe('Festa Importada')
    }

    const defaultPath = await app.evaluate(() => (globalThis as { __lastOpenDialogDefaultPath?: string }).__lastOpenDialogDefaultPath)
    expect(defaultPath).toBe(join(dirs.desktop, 'Foto mágica'))

    const laptopGallery = operatorWindow.getByTestId('laptop-gallery')
    await expect(laptopGallery.getByRole('button', { name: 'Abrir a montagem 20-00-00.jpg' })).toBeVisible()
  })

  test('rejects an empty folder outside the events root', async ({ app, operatorWindow, dirs }) => {
    const folder = join(dirs.desktop, 'Other')
    mkdirSync(folder, { recursive: true })
    await app.evaluate(({ dialog }, targetFolder) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [targetFolder] })) as typeof dialog.showOpenDialog
    }, folder)

    expect(await operatorWindow.evaluate(() => window.fotomagica.event.import())).toEqual({ ok: false, reason: 'invalid-folder' })
  })

  test('shows a clear pt-BR error for an invalid folder without crashing', async ({ app, operatorWindow, dirs }) => {
    const invalidFolder = join(dirs.desktop, 'Foto mágica', 'Pasta Comum')
    mkdirSync(invalidFolder, { recursive: true })
    writeFileSync(join(invalidFolder, 'notas.txt'), 'not an event')

    await app.evaluate(({ dialog }, targetFolder) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [targetFolder] })) as typeof dialog.showOpenDialog
    }, invalidFolder)

    const importButton = operatorWindow.getByRole('button', { name: 'Importar evento' })
    await expect(importButton).toBeEnabled()
    await importButton.click()

    await expect(operatorWindow.getByRole('alert')).toHaveText(
      'Esta pasta não é um evento do Foto Mágica. Escolha uma pasta que já tenha fotos do evento.',
    )
    expect(await operatorWindow.evaluate(() => window.fotomagica.session.getState())).toEqual({ kind: 'idle' })
    await expect(operatorWindow.getByTestId('create-event-card')).toBeVisible()
  })
})
