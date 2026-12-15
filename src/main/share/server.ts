import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { basename, dirname, join } from 'node:path'
import { FRAMED_DIR } from '@shared/files'
import { parseShareRoute } from '@shared/share'
import { notFoundPage, sharePage } from './page'
import type { ShareRegistry } from './registry'

/** What the server can answer: each round's originals by token. */
export type ShareSources = { registry: ShareRegistry }

/**
 * What a guest gets for an original's path: its framed copy in the event's `Fotos/` (cut as on the
 * montage, DESIGN §17) once written, otherwise the original (a round from before, or the second it
 * takes to write them).
 */
async function guestPhotoPath(original: string): Promise<string> {
  const framed = join(dirname(dirname(original)), FRAMED_DIR, basename(original))
  return (await stat(framed).catch(() => null))?.isFile() ? framed : original
}

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
}

function sendHtml(req: IncomingMessage, res: ServerResponse, body: string, status = 200): void {
  res.writeHead(status, {
    ...BASE_HEADERS,
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
  })
  res.end(req.method === 'HEAD' ? undefined : body)
}

function notFound(req: IncomingMessage, res: ServerResponse): void {
  sendHtml(req, res, notFoundPage(), 404)
}

async function sendJpeg(req: IncomingMessage, res: ServerResponse, path: string, fileName: string): Promise<void> {
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return notFound(req, res)
  res.writeHead(200, {
    ...BASE_HEADERS,
    'Content-Type': 'image/jpeg',
    'Content-Length': info.size,
    'Content-Disposition': `inline; filename="foto-magica-${fileName.replace(/[^\w.-]/g, '')}"`,
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(path)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

async function handle(sources: ShareSources, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { ...BASE_HEADERS, Allow: 'GET, HEAD' })
    res.end()
    return
  }
  const route = parseShareRoute(req.url ?? '')
  if (!route) return notFound(req, res)

  const file = sources.registry.get(route.token)
  if (!file) return notFound(req, res)
  if (route.kind === 'page') return sendHtml(req, res, sharePage(route.token, file.fileName, file.photos.map((photo) => photo.index)))
  const photo = file.photos.find((candidate) => candidate.index === route.index)
  if (!photo) return notFound(req, res)
  return sendJpeg(req, res, await guestPhotoPath(photo.path), file.fileName.replace(/\.jpg$/, `-${route.index}.jpg`))
}

/**
 * The read-only photo server on the event Wi-Fi (DESIGN §17): plain `node:http`, bound to one
 * address, answering only the registry's round tokens. No directory listing, no upload, and only
 * files registered for a round are ever served.
 * Guests only ever get each capture alone (its framed copy, else the original), never the montage with the template.
 */
export function startShareServer(sources: ShareSources, host: string, port: number): Promise<Server> {
  const server = createServer((req, res) => {
    handle(sources, req, res).catch(() => {
      if (!res.headersSent) notFound(req, res)
      else res.destroy()
    })
  })
  server.headersTimeout = 10_000
  server.requestTimeout = 30_000
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve(server)
    })
  })
}

export function stopServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
}
