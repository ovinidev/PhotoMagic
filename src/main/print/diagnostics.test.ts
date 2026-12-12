import { describe, expect, it, vi } from 'vitest'
import { detectionFingerprint, formatDetectionDiagnostic, formatStartupDiagnostic } from './diagnostics'
import { createDnpPrinter } from './WindowsDnpPrinter'

const ENV = { appVersion: '2.1.0', os: 'win32 10.0.22631 (x64)' }

describe('printer diagnostics', () => {
  it('formats a startup line with app version, OS, mode and match rule', () => {
    const line = formatStartupDiagnostic(ENV, 'windows')
    expect(line.startsWith('startup ')).toBe(true)
    expect(JSON.parse(line.slice('startup '.length))).toEqual({
      appVersion: '2.1.0',
      os: 'win32 10.0.22631 (x64)',
      mode: 'windows',
      matchRule: '/DS-RX1/i',
    })
  })

  it('formats a not-found detection with full OS printer list and driver hint', () => {
    const line = formatDetectionDiagnostic(ENV, {
      ok: true,
      source: 'inspect',
      printers: [
        { name: 'Microsoft Print to PDF', status: 0, workOffline: false, isDefault: true, driverName: 'Microsoft Print To PDF' },
        { name: 'Impressora Cabine', status: 0x80, workOffline: true, isDefault: false, driverName: 'DNP DS-RX1' },
      ],
      matchedQueue: null,
      status: { kind: 'not-found' },
    })
    const payload = JSON.parse(line.slice('detect '.length))
    expect(payload).toMatchObject({
      source: 'inspect',
      appVersion: '2.1.0',
      os: 'win32 10.0.22631 (x64)',
      matchRule: '/DS-RX1/i',
      helperState: 'ok',
      dnpDriverDetected: true,
      matchedQueue: null,
      status: { kind: 'not-found' },
      error: null,
    })
    expect(payload.printers).toEqual([
      { name: 'Microsoft Print to PDF', status: '0x0', flags: [], workOffline: false, isDefault: true, driverName: 'Microsoft Print To PDF' },
      { name: 'Impressora Cabine', status: '0x80', flags: ['offline'], workOffline: true, isDefault: false, driverName: 'DNP DS-RX1' },
    ])
  })

  it('suppresses duplicate poll logs when unchanged, logs on change, and always logs on inspect', async () => {
    const lines: string[] = []
    let printers = [{ name: 'Microsoft Print to PDF', status: 0, workOffline: false, isDefault: true, driverName: 'Microsoft Print To PDF' }]
    const request = vi.fn(async () => ({ ok: true as const, printers }))
    const printer = createDnpPrinter({ bridge: { request }, log: (line) => lines.push(line), env: ENV })

    // First poll logs.
    await printer.status()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('"source":"poll"')

    // Identical second poll is suppressed.
    await printer.status()
    expect(lines).toHaveLength(1)

    // Manual inspect always logs even when the list did not change.
    await printer.inspect()
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('"source":"inspect"')

    // A change in the printer list logs again on poll.
    printers = [...printers, { name: 'DNP DS-RX1', status: 0, workOffline: false, isDefault: false, driverName: 'DNP DS-RX1' }]
    await printer.status()
    expect(lines).toHaveLength(3)
    expect(lines[2]).toContain('"matchedQueue":"DNP DS-RX1"')
  })

  it('logs helper errors and changes fingerprint on recovery', async () => {
    const lines: string[] = []
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error('print helper timed out'))
      .mockRejectedValueOnce(new Error('print helper timed out'))
      .mockResolvedValueOnce({ ok: true as const, printers: [] })
    const printer = createDnpPrinter({ bridge: { request }, log: (line) => lines.push(line), env: ENV })

    await printer.status()
    await printer.status()
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('"helperState":"error"')
    expect(lines[0]).toContain('print helper timed out')

    await printer.status()
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('"helperState":"ok"')
  })

  it('ignores source in detectionFingerprint so poll and inspect share deduplication', () => {
    const a = detectionFingerprint({ ok: true, source: 'poll', printers: [], matchedQueue: null, status: { kind: 'not-found' } })
    const b = detectionFingerprint({ ok: true, source: 'inspect', printers: [], matchedQueue: null, status: { kind: 'not-found' } })
    expect(a).toBe(b)
  })
})
