import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildDiagnosticLogBundle, createFileLog, LOGS_DIR, QR_LOG } from './log'

let dir: string

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

describe('createFileLog', () => {
  it('appends timestamped lines in order under <userData>/logs', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-log-'))
    const log = createFileLog(dir, 'test.log')
    log('info', 'first')
    log('error', new Error('boom'))
    log('warn', { code: 7 })
    await log.flushed()
    const lines = (await readFile(join(dir, LOGS_DIR, 'test.log'), 'utf8')).trim().split('\n')
    expect(lines[0]).toMatch(/^\d{4}-\d{2}-\d{2}T.* \[info\] first$/)
    expect(lines[1]).toContain('[error] Error: boom')
    expect(lines.at(-1)).toMatch(/\[warn\] \{"code":7\}$/)
  })

  it('rotates to <fileName>.1 once the log exceeds maxBytes', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-log-'))
    const log = createFileLog(dir, 'print.log', { maxBytes: 80 })
    log('info', 'first-line-1234567890')
    log('info', 'second-line-1234567890')
    await log.flushed()
    const current = await readFile(join(dir, LOGS_DIR, 'print.log'), 'utf8')
    const rotated = await readFile(join(dir, LOGS_DIR, 'print.log.1'), 'utf8')
    expect(rotated).toContain('first-line-1234567890')
    expect(current).toContain('second-line-1234567890')
    expect(current).not.toContain('first-line-1234567890')
  })

  it('never throws when the folder cannot be created', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-log-'))
    const blocker = join(dir, 'file')
    await writeFile(blocker, '')
    const log = createFileLog(blocker, 'test.log')
    expect(() => log('info', 'x')).not.toThrow()
    await expect(log.flushed()).resolves.toBeUndefined()
  })
})

describe('buildDiagnosticLogBundle', () => {
  it('bundles printer and QR logs (including rotated backups) into one document', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-bundle-'))
    const printLog = createFileLog(dir, 'print.log', { maxBytes: 80 })
    printLog('info', 'printer-rotated-1234567890')
    printLog('error', 'printer-current-1234567890')
    const qrLog = createFileLog(dir, QR_LOG)
    qrLog('error', 'qr-bind-failed')
    await Promise.all([printLog.flushed(), qrLog.flushed()])

    const bundle = await buildDiagnosticLogBundle(dir, { version: '0.2.63', now: new Date('2026-12-15T12:00:00.000Z') })
    expect(bundle).toContain('Versão: 0.2.63')
    expect(bundle).toContain('Gerado em: 2026-12-15T12:00:00.000Z')
    expect(bundle).toContain('--- Impressora (print.log) ---')
    expect(bundle).toContain('printer-rotated-1234567890')
    expect(bundle).toContain('printer-current-1234567890')
    expect(bundle).toContain('--- QR code (qr.log) ---')
    expect(bundle).toContain('qr-bind-failed')
  })

  it('falls back to (sem registros) when log files are missing', async () => {
    dir = await mkdtemp(join(tmpdir(), 'fm-bundle-empty-'))
    const bundle = await buildDiagnosticLogBundle(dir, { version: '0.2.63' })
    expect(bundle).toContain('--- Impressora (print.log) ---\n(sem registros)')
    expect(bundle).toContain('--- QR code (qr.log) ---\n(sem registros)')
  })
})
