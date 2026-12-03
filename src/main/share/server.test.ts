import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createEventGallery, type EventGallery } from './eventGallery'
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
    server = await startShareServer({ registry, gallery: createEventGallery() }, '127.0.0.1', 0)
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
    const text = await response.text()
    expect(text).not.toContain('nope')
    expect(text).not.toContain('montage')
  })

  it('refuses writes', async () => {
    expect((await fetch(`${base}/p/${token}`, { method: 'POST', body: 'x' })).status).toBe(405)
  })
})

describe('event gallery over localhost (DESIGN §17)', () => {
  let server: Server
  let base: string
  let gallery: EventGallery
  let token: string
  let otherToken: string
  let jpeg: Buffer

  beforeEach(async () => {
    const sharp = (await import('sharp')).default
    jpeg = await sharp({ create: { width: 64, height: 43, channels: 3, background: '#c33' } }).jpeg().toBuffer()
    const root = await mkdtemp(join(tmpdir(), 'fotomagica-gallery-'))
    const event = join(root, 'Festa')
    const other = join(root, 'Outra')
    await mkdir(event)
    await mkdir(other)
    await writeFile(join(event, '21-45-08.jpg'), 'montage')
    await writeFile(join(event, '21-50-00.jpg'), 'montage')
    await writeFile(join(event, '20-00-00.jpg'), 'montage of a round from before the originals')
    await mkdir(join(event, 'Originais'))
    for (const n of [1, 2, 3]) await writeFile(join(event, 'Originais', `21-45-08_${n}.jpg`), jpeg)
    await writeFile(join(event, 'Originais', '21-50-00_1.jpg'), jpeg)
    await writeFile(join(event, 'notes.txt'), 'nope')
    await writeFile(join(other, '22-00-00.jpg'), jpeg)
    await writeFile(join(root, '23-00-00.jpg'), jpeg)
    gallery = createEventGallery()
    otherToken = gallery.open({ name: 'Outra', folder: other }).token
    token = gallery.open({ name: 'Festa <b>', folder: event }).token
    server = await startShareServer({ registry: createShareRegistry(), gallery }, '127.0.0.1', 0)
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    await stopServer(server)
  })

  it('lists only this event\'s rounds with their original photos, thumbnails and download links', async () => {
    const page = await fetch(`${base}/e/${token}`)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    const html = await page.text()
    expect(html).toContain('Fotos da festa Festa &lt;b&gt;')
    expect(html).toContain(`/e/${token}/t/21-45-08.jpg/3`)
    expect(html).toContain('Abra a foto. Toque e segure a imagem e escolha a opção de salvar no app Fotos')
    expect(html).toContain(`href="/e/${token}/f/21-50-00.jpg/1" aria-label="Abrir foto 1 das 21:50:00"`)
    expect(html).not.toContain(`/e/${token}/f/21-50-00.jpg/2`)
    expect(html).toContain('Rodada das 21:45:08')
    expect(html).toContain('4 fotos')
    // A round saved before originals were kept shows nothing (never its montage).
    expect(html).not.toContain('20-00-00')
    expect(html).not.toContain('22-00-00')
    expect(html).not.toContain('23-00-00')
    expect(html).not.toContain('notes.txt')
    expect(html).not.toContain('<script')

    const full = await fetch(`${base}/e/${token}/f/21-45-08.jpg/2`)
    expect(full.status).toBe(200)
    expect(full.headers.get('content-disposition')).toMatch(/^inline;/)
    expect(Buffer.from(await full.arrayBuffer())).toEqual(jpeg)
    const thumb = await fetch(`${base}/e/${token}/t/21-45-08.jpg/2`)
    expect(thumb.status).toBe(200)
    expect(thumb.headers.get('content-type')).toBe('image/jpeg')
  })

  it('serves the framed copy from Fotos/ once written, the original otherwise, on the gallery and the round page', async () => {
    const framed = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9, 0xff, 0xd9])
    const folder = gallery.current()!.folder
    await mkdir(join(folder, 'Fotos'))
    await writeFile(join(folder, 'Fotos', '21-45-08_2.jpg'), framed)
    expect(Buffer.from(await (await fetch(`${base}/e/${token}/f/21-45-08.jpg/2`)).arrayBuffer())).toEqual(framed)
    expect(Buffer.from(await (await fetch(`${base}/e/${token}/f/21-45-08.jpg/1`)).arrayBuffer())).toEqual(jpeg)

    const registry = createShareRegistry()
    const round = registry.add({ fileName: '21-45-08.jpg', photos: [1, 2].map((index) => ({ index: index as 1 | 2, path: join(folder, 'Originais', `21-45-08_${index}.jpg`) })) })
    const own = await startShareServer({ registry, gallery }, '127.0.0.1', 0)
    const ownBase = `http://127.0.0.1:${(own.address() as AddressInfo).port}`
    expect(Buffer.from(await (await fetch(`${ownBase}/p/${round}/foto-2.jpg`)).arrayBuffer())).toEqual(framed)
    expect(Buffer.from(await (await fetch(`${ownBase}/p/${round}/foto-1.jpg`)).arrayBuffer())).toEqual(jpeg)
    await stopServer(own)
  })

  it.each([
    '/e/TOKEN/f/21-45-08.jpg',
    '/e/TOKEN/f/21-50-00.jpg/2',
    '/e/TOKEN/f/20-00-00.jpg/1',
    '/e/TOKEN/f/22-00-00.jpg/1',
    '/e/TOKEN/f/23-00-00.jpg/1',
    '/e/TOKEN/f/../23-00-00.jpg',
    '/e/TOKEN/f/..%2F23-00-00.jpg',
    '/e/TOKEN/f/..%2FOutra%2F22-00-00.jpg',
    '/e/TOKEN/f/notes.txt',
    '/e/TOKEN/t/notes.txt',
    '/e/TOKEN/',
    '/e/TOKEN/f/',
    '/e/OTHER',
    '/e/AAAAAAAAAAAAAAAAAAAAAA',
    '/e/',
  ])('answers 404 to %s', async (path) => {
    const response = await fetch(`${base}${path.replace('TOKEN', token).replace('OTHER', otherToken)}`)
    expect(response.status).toBe(404)
    expect(await response.text()).not.toContain('nope')
  })

  it('answers 404 once the event ends', async () => {
    gallery.close()
    expect((await fetch(`${base}/e/${token}`)).status).toBe(404)
    expect((await fetch(`${base}/e/${token}/f/21-45-08.jpg/1`)).status).toBe(404)
  })
})
