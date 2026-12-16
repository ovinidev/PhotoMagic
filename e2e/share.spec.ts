import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, test } from './fixtures'
import { PRINT_TIMEOUT, startEvent, takePhotos } from './event'
import { E2E_SHARE_PORT, enableShare, shareE2E } from './share'

test.describe('offline photo download (DESIGN §17)', () => {
  test.describe('Wi-Fi with characters the QR escapes', () => {
    test.use(shareE2E({ ssid: 'Festa;1', password: 'a:b-festa' }))

    test('each TV QR serves only the raw original photos from its own round', async ({ app, operatorWindow, dirs }) => {
      await enableShare(operatorWindow)
      const tv = await startEvent(app, operatorWindow, { name: 'Festa' })
      await takePhotos(tv, 3)
      await expect(tv.getByTestId('share-qr')).toHaveCount(0)
      await tv.getByRole('button', { name: 'Imprimir' }).click()
      await expect(tv.getByTestId('print-screen')).toHaveAttribute('data-phase', 'printed', { timeout: PRINT_TIMEOUT })

      // The framed copies are written while the sheet prints, in Fotos/.
      const framed = join(dirs.desktop, 'Foto mágica', 'Festa', 'Fotos')
      const framedCount = () => (existsSync(framed) ? readdirSync(framed).length : 0)
      await expect.poll(framedCount).toBe(3)

      await expect(tv.getByText('1. Conecte-se ao Wi-Fi')).toBeVisible()
      await expect(tv.getByText('2. Escaneie para baixar')).toBeVisible()
      await expect(tv.getByTestId('share-qr-wifi')).toHaveAttribute('data-qr-text', String.raw`WIFI:T:WPA;S:Festa\;1;P:a\:b-festa;;`)
      await expect(tv.getByTestId('share-qr-link').locator('img')).toBeVisible()
      const url = await tv.getByTestId('share-qr-link').getAttribute('data-qr-text')
      expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${E2E_SHARE_PORT}/p/[A-Za-z0-9_-]{22}$`))

      const page = await fetch(url!)
      expect(page.status).toBe(200)
      const html = await page.text()
      expect(html).toContain('<h1>Fotos da rodada</h1>')
      expect(html).toContain('escolha a opção de salvar no app Fotos')
      expect(html).toContain('<footer class="credit">Feito por @ovinidev</footer>')
      // The originals are kept next to the montage, in Originais/.
      const originals = join(dirs.desktop, 'Foto mágica', 'Festa', 'Originais')
      const firstFiles = readdirSync(originals)
      expect(firstFiles).toHaveLength(3)
      for (const n of [1, 2, 3]) {
        expect(html).toContain(`Baixar JPG da foto ${n}`)
        const file = firstFiles.find((name) => name.endsWith(`_${n}.jpg`))!
        const photo = await fetch(`${url}/foto-${n}.jpg`)
        expect(photo.headers.get('content-type')).toBe('image/jpeg')
        const downloaded = Buffer.from(await photo.arrayBuffer())
        const rawOriginal = readFileSync(join(originals, file))
        // The raw full-resolution capture from Originais/, never the 358×532 framed crop or the montage.
        expect(downloaded.equals(rawOriginal)).toBe(true)
        const meta = await sharp(downloaded).metadata()
        expect(`${meta.width}x${meta.height}`).not.toBe('358x532')
      }
      expect((await fetch(`${url}/foto.jpg`)).status).toBe(404)
      expect((await fetch(`http://127.0.0.1:${E2E_SHARE_PORT}/`)).status).toBe(404)

      // A new round takes the link off the TV; the phone that has it can still download.
      await tv.getByRole('button', { name: 'Nova rodada' }).click()
      await expect(tv.getByTestId('share-qr')).toHaveCount(0)
      await takePhotos(tv, 3)
      await tv.getByRole('button', { name: 'Imprimir' }).click()
      await expect(tv.getByTestId('print-screen')).toHaveAttribute('data-phase', 'printed', { timeout: PRINT_TIMEOUT })
      const nextUrl = await tv.getByTestId('share-qr-link').getAttribute('data-qr-text')
      expect(nextUrl).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${E2E_SHARE_PORT}/p/[A-Za-z0-9_-]{22}$`))
      expect(nextUrl).not.toBe(url)
      const nextFiles = readdirSync(originals).filter((name) => !firstFiles.includes(name))
      expect(nextFiles).toHaveLength(3)
      await expect.poll(framedCount).toBe(6)

      // Reopen both links after the second print and match every resource with its raw original.
      for (const [link, files] of [[url!, firstFiles], [nextUrl!, nextFiles]] as const) {
        const response = await fetch(link)
        expect(response.status).toBe(200)
        const markup = await response.text()
        const images = [...markup.matchAll(/<img [^>]*src="([^"]+)"/g)].map((match) => match[1])
        expect(images).toEqual([1, 2, 3].map((n) => `${new URL(link).pathname}/foto-${n}.jpg`))
        expect(markup).not.toContain('/e/')
        for (const n of [1, 2, 3]) {
          const file = files.find((name) => name.endsWith(`_${n}.jpg`))!
          const photo = await fetch(`${link}/foto-${n}.jpg`)
          expect(photo.status).toBe(200)
          expect(photo.headers.get('content-disposition')).toBe(`inline; filename="foto-magica-${file.replace(/_(\d\.jpg)$/, '-$1')}"`)
          expect(Buffer.from(await photo.arrayBuffer()).equals(readFileSync(join(originals, file)))).toBe(true)
        }
      }
    })
  })

  test.describe('Foto no celular dialog, hotspot found', () => {
    test.use(shareE2E({ ssid: 'Festa', password: 'festa2026' }))

    test('Tentar de novo turns it on with the hotspot Wi-Fi, and the switch turns it off and on at once', async ({ operatorWindow }) => {
      const card = operatorWindow.getByTestId('share-settings')
      await expect(card.getByTestId('share-status')).toHaveText('Desligado')
      await card.getByRole('button', { name: 'Configurar' }).click()
      const panel = operatorWindow.getByTestId('share-settings-panel')
      await expect(panel.locator('input')).toHaveCount(1)
      await expect(panel.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0)
      const toggle = panel.getByLabel('Mostrar QR code para baixar a foto')
      await toggle.check()
      await panel.getByRole('button', { name: 'Tentar de novo' }).click()
      await expect(panel.getByTestId('share-status')).toHaveText('Funcionando em Festa')
      await toggle.uncheck()
      await expect(panel.getByTestId('share-status')).toHaveText('Desligado')
      await toggle.check()
      await expect(panel.getByTestId('share-status')).toHaveText('Funcionando em Festa')
      await panel.getByRole('button', { name: 'Fechar' }).click()
      await expect(card.getByTestId('share-status')).toHaveText('Funcionando em Festa')
    })
  })

  test.describe('Foto no celular dialog, hotspot off', () => {
    test.use(shareE2E(null))

    test('Tentar de novo says how to turn the hotspot on, and the switch never binds another network', async ({ operatorWindow }) => {
      const card = operatorWindow.getByTestId('share-settings')
      await card.getByRole('button', { name: 'Configurar' }).click()
      const panel = operatorWindow.getByTestId('share-settings-panel')
      await expect(panel.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0)
      const toggle = panel.getByLabel('Mostrar QR code para baixar a foto')
      await toggle.check()
      await expect(panel.getByTestId('share-status')).toContainText('Ligue o Hotspot móvel nas Configurações do Windows')
      await panel.getByRole('button', { name: 'Tentar de novo' }).click()
      await expect(panel.getByTestId('share-status')).toContainText('Ligue o Hotspot móvel nas Configurações do Windows')
      await panel.getByRole('button', { name: 'Fechar' }).click()
      await expect(card.getByTestId('share-status')).toHaveText('Não está funcionando. Veja em Configurar.')
      // With no hotspot the switch never binds another network: on says what to do, off is simply off.
      await card.getByRole('button', { name: 'Configurar' }).click()
      await toggle.check()
      await expect(panel.getByTestId('share-status')).toContainText('Ligue o Hotspot móvel')
      await toggle.uncheck()
      await expect(panel.getByTestId('share-status')).toHaveText('Desligado')
    })
  })
})
