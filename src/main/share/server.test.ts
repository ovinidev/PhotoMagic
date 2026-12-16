import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createShareRegistry } from './registry'
import { startShareServer, stopServer } from './server'

describe('local photo server over localhost (DESIGN §17)', () => {
  let server: Server
  let base: string
  let token: string
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])

  beforeEach(async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fotomagica-share-'))
    await writeFile(join(dir, '21-45-08.jpg'), Buffer.from('montage with the template'))
    await writeFile(join(dir, '21-45-08_1.jpg'), jpeg)
    await writeFile(join(dir, '21-45-08_2.jpg'), Buffer.from([0xff, 0xd8, 2, 0xff, 0xd9]))
    await writeFile(join(dir, 'secret.txt'), 'nope')
    const registry = createShareRegistry()
    token = registry.add({
      fileName: '21-45-08.jpg',
      photos: [
        { index: 1, path: join(dir, '21-45-08_1.jpg') },
        { index: 2, path: join(dir, '21-45-08_2.jpg') },
      ],
    })
    server = await startShareServer({ registry }, '127.0.0.1', 0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    await stopServer(server)
  })

  it('serves the pt-BR page with the round original photos, never the montage, for a known token', async () => {
    const page = await fetch(`${base}/p/${token}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('Toque e segure a imagem e escolha a opção de salvar no app Fotos')
    expect(html).toContain('Baixar JPG da foto 1')
    expect(html).toContain('Baixar JPG da foto 2')
    expect(html).toContain(`/p/${token}/foto-1.jpg`)
    expect(html).not.toContain('foto-3.jpg')
    expect(html).toContain('<footer class="credit">Feito por @ovinidev</footer>')
    expect(html).not.toMatch(/https?:\/\//)

    const photo = await fetch(`${base}/p/${token}/foto-1.jpg`)
    expect(photo.status).toBe(200)
    expect(photo.headers.get('content-type')).toBe('image/jpeg')
    expect(photo.headers.get('content-disposition')).toMatch(/^inline;/)
    expect(Buffer.from(await photo.arrayBuffer())).toEqual(jpeg)
  })

  it.each([
    '/',
    '/p/',
    '/p/AAAAAAAAAAAAAAAAAAAAAA',
    `/p/TOKEN/../secret.txt`,
    `/p/TOKEN/..%2Fsecret.txt`,
    '/secret.txt',
    '/p/TOKEN/secret.txt',
    '/p/TOKEN/foto.jpg',
    '/p/TOKEN/foto-3.jpg',
  ])('answers 404 to %s', async (path) => {
    const response = await fetch(`${base}${path.replace('TOKEN', token)}`)
    expect(response.status).toBe(404)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
    const text = await response.text()
    expect(text).toContain('Este link expirou. Peça a foto ao anfitrião da festa.')
    expect(text).not.toContain('nope')
    expect(text).not.toContain('montage')
  })

  it('refuses writes', async () => {
    expect((await fetch(`${base}/p/${token}`, { method: 'POST', body: 'x' })).status).toBe(405)
  })

  it('serves the raw original from Originais/ even when a framed copy exists in Fotos/', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'fotomagica-original-'))
    const framed = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 0xff, 0xd9])
    await mkdir(join(folder, 'Originais'))
    await mkdir(join(folder, 'Fotos'))
    await writeFile(join(folder, 'Originais', '21-45-08_1.jpg'), jpeg)
    await writeFile(join(folder, 'Originais', '21-45-08_2.jpg'), jpeg)
    await writeFile(join(folder, 'Fotos', '21-45-08_2.jpg'), framed)

    const registry = createShareRegistry()
    const round = registry.add({ fileName: '21-45-08.jpg', photos: [1, 2].map((index) => ({ index: index as 1 | 2, path: join(folder, 'Originais', `21-45-08_${index}.jpg`) })) })
    const own = await startShareServer({ registry }, '127.0.0.1', 0)
    const ownBase = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
    expect(Buffer.from(await (await fetch(`${ownBase}/p/${round}/foto-2.jpg`)).arrayBuffer())).toEqual(jpeg)
    expect(Buffer.from(await (await fetch(`${ownBase}/p/${round}/foto-1.jpg`)).arrayBuffer())).toEqual(jpeg)
    await stopServer(own)
  })
})
