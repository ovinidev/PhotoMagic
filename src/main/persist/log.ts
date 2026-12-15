import { appendFile, mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

export const LOGS_DIR = 'logs'
export const QR_LOG = 'qr.log'
export const DEFAULT_MAX_LOG_BYTES = 512 * 1024

export type LogLevel = 'info' | 'warn' | 'error'
export type FileLog = (level: LogLevel, message: unknown) => void

export function logsDir(userData: string): string {
  return join(userData, LOGS_DIR)
}

function format(message: unknown): string {
  if (message instanceof Error) return message.stack ?? message.message
  return typeof message === 'string' ? message : JSON.stringify(message)
}

async function rotateIfNeeded(file: string, nextBytes: number, maxBytes: number): Promise<void> {
  if (maxBytes <= 0) return
  try {
    const info = await stat(file)
    if (info.size > 0 && info.size + nextBytes > maxBytes) {
      const backup = `${file}.1`
      await rm(backup, { force: true })
      await rename(file, backup)
    }
  } catch {
    // Missing file or transient stat error: proceed to append.
  }
}

/**
 * Appends timestamped lines to `<userData>/logs/<fileName>` (never the event folder), in order.
 * Rotates to `<fileName>.1` once the file exceeds `maxBytes` (512 KiB by default).
 * A packaged Windows app has no console, so these files are what the owner sends back after a
 * test on the device. Writing never throws: a failure here must not reach the operator.
 */
export function createFileLog(
  userData: string,
  fileName: string,
  options: { maxBytes?: number } = {},
): FileLog & { flushed: () => Promise<unknown> } {
  const folder = logsDir(userData)
  const file = join(folder, fileName)
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_LOG_BYTES
  let queue: Promise<unknown> = mkdir(folder, { recursive: true }).catch(() => {})
  const write: FileLog = (level, message) => {
    const line = `${new Date().toISOString()} [${level}] ${format(message)}\n`
    const bytes = Buffer.byteLength(line, 'utf8')
    queue = queue
      .then(async () => {
        await rotateIfNeeded(file, bytes, maxBytes)
        await appendFile(file, line)
      })
      .catch(() => {})
  }
  return Object.assign(write, { flushed: () => queue })
}

async function readLogWithBackup(folder: string, fileName: string): Promise<string> {
  const parts: string[] = []
  for (const name of [`${fileName}.1`, fileName]) {
    try {
      const content = (await readFile(join(folder, name), 'utf8')).trim()
      if (content) parts.push(content)
    } catch {
      // Missing log file: skip quietly.
    }
  }
  return parts.length > 0 ? parts.join('\n') : '(sem registros)'
}

/**
 * Bundles printer (`print.log`) and QR code (`qr.log`) diagnostic logs (including rotated `.1`
 * backups) into a single UTF-8 text document for remote support.
 */
export async function buildDiagnosticLogBundle(
  userData: string,
  options: { version: string; now?: Date },
): Promise<string> {
  const folder = logsDir(userData)
  const [printerLogs, qrLogs] = await Promise.all([
    readLogWithBackup(folder, 'print.log'),
    readLogWithBackup(folder, QR_LOG),
  ])
  const generatedAt = (options.now ?? new Date()).toISOString()
  return [
    '=== Foto Mágica — Logs de diagnóstico ===',
    `Gerado em: ${generatedAt}`,
    `Versão: ${options.version}`,
    '',
    '--- Impressora (print.log) ---',
    printerLogs,
    '',
    '--- QR code (qr.log) ---',
    qrLogs,
    '',
  ].join('\n')
}
