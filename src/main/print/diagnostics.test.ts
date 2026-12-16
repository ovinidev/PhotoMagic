import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { detectionFingerprint, formatDetectionDiagnostic, formatStartupDiagnostic } from './diagnostics'
import { listResponseSchema, parseResponseLine } from './dnp/protocol'
import { dnpStatus, evaluateDnpMatch, PRINTER_ATTRIBUTES, PRINTER_STATUS } from './dnp/spooler'
import { createDnpPrinter } from './WindowsDnpPrinter'

const ENV = { appVersion: '2.1.0', os: 'win32 10.0.22631 (x64)' }

describe('printer diagnostics & matching', () => {
  it('formats a startup line with app version, OS, mode and match rules', () => {
    const line = formatStartupDiagnostic(ENV, 'windows')
    expect(line.startsWith('startup ')).toBe(true)
    expect(JSON.parse(line.slice('startup '.length))).toMatchObject({
      appVersion: '2.1.0',
      os: 'win32 10.0.22631 (x64)',
      mode: 'windows',
      matchRule: '/DS-RX1/i',
    })
  })

  it('matches a renamed queue by driverName and reports offline instead of not-found when workOffline is true', () => {
    const queues = [
      {
        name: 'Microsoft Print to PDF',
        status: 0,
        workOffline: false,
        isDefault: true,
        driverName: 'Microsoft Print To PDF',
        portName: 'PORTPROMPT:',
        portType: 'PORTPROMPT',
      },
      {
        name: 'Impressora Cabine',
        status: PRINTER_STATUS.offline,
        attributes: PRINTER_ATTRIBUTES.local | PRINTER_ATTRIBUTES.workOffline,
        workOffline: true,
        isDefault: false,
        driverName: 'DNP DS-RX1',
        driverVersion: '1.0.4.0',
        portName: 'USB001',
        portType: 'USB',
        queuedJobs: 0,
      },
    ]

    const evaluation = evaluateDnpMatch(queues)
    expect(evaluation.queue).toBe('Impressora Cabine')
    expect(evaluation.matchReason).toBe('driverName matches /DS-RX1/i')
    expect(evaluation.candidates).toEqual([
      {
        name: 'Microsoft Print to PDF',
        driverName: 'Microsoft Print To PDF',
        portName: 'PORTPROMPT:',
        accepted: false,
        reason: 'name, driverName and pnpDeviceId did not match /DS-RX1/i or VID_1452',
      },
      {
        name: 'Impressora Cabine',
        driverName: 'DNP DS-RX1',
        portName: 'USB001',
        accepted: true,
        reason: 'driverName matches /DS-RX1/i',
      },
    ])

    const result = dnpStatus(queues)
    expect(result).toEqual({ queue: 'Impressora Cabine', status: { kind: 'offline' } })
  })

  it('formats full OS metadata, spooler service, USB devices, DNP drivers and match decisions', () => {
    const line = formatDetectionDiagnostic(ENV, {
      ok: true,
      source: 'inspect',
      spoolerService: { status: 'Running', startType: 'Automatic' },
      usbDevices: [
        {
          name: 'USB Printing Support',
          manufacturer: 'Dai Nippon Printing',
          deviceId: 'USB\\VID_1452&PID_9001\\RX12345',
          vid: '1452',
          pid: '9001',
          status: 'OK',
          isDnp: true,
        },
      ],
      dnpDrivers: [{ name: 'DNP DS-RX1', version: '1.0.4.0' }],
      printers: [
        {
          name: 'Microsoft Print to PDF',
          status: 0,
          workOffline: false,
          isDefault: true,
          driverName: 'Microsoft Print To PDF',
          portName: 'PORTPROMPT:',
          portType: 'PORTPROMPT',
        },
        {
          name: 'Impressora Cabine',
          status: PRINTER_STATUS.offline,
          attributes: PRINTER_ATTRIBUTES.local | PRINTER_ATTRIBUTES.workOffline,
          workOffline: true,
          isDefault: false,
          driverName: 'DNP DS-RX1',
          driverVersion: '1.0.4.0',
          shareName: 'Cabine',
          portName: 'USB001',
          portType: 'USB',
          printProcessor: 'winprint',
          queuedJobs: 2,
          location: 'Salao',
          comment: 'RX1',
          pnpDeviceId: 'USB\\VID_1452&PID_9001\\RX12345',
        },
      ],
      matchedQueue: 'Impressora Cabine',
      status: { kind: 'offline' },
    })

    const payload = JSON.parse(line.slice('detect '.length))
    expect(payload).toMatchObject({
      source: 'inspect',
      appVersion: '2.1.0',
      os: 'win32 10.0.22631 (x64)',
      helperState: 'ok',
      spoolerService: { status: 'Running', startType: 'Automatic' },
      dnpDriverDetected: true,
      dnpUsbDetected: true,
      matchedQueue: 'Impressora Cabine',
      matchReason: 'driverName matches /DS-RX1/i',
      status: { kind: 'offline' },
      error: null,
    })
    expect(payload.printers[1]).toMatchObject({
      name: 'Impressora Cabine',
      portName: 'USB001',
      portType: 'USB',
      driverName: 'DNP DS-RX1',
      driverVersion: '1.0.4.0',
      status: '0x80',
      statusFlags: ['offline'],
      attributes: '0x440',
      attributeFlags: ['local', 'workOffline'],
      queuedJobs: 2,
    })
    expect(payload.usbDevices).toHaveLength(1)
    expect(payload.dnpDrivers).toEqual([{ name: 'DNP DS-RX1', version: '1.0.4.0' }])
    expect(payload.matchDecisions).toHaveLength(2)
  })

  it('suppresses duplicate poll logs when unchanged, logs on change, and always logs on inspect and print', async () => {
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

    // Every print attempt logs even when the list did not change, and never logs customer JPEG paths.
    const printResult = await printer.print({ jpegPath: 'C:\\Events\\Casamento Ana\\21-45-08.jpg', copies: 1 })
    expect(printResult.ok).toBe(false)
    expect(lines).toHaveLength(3)
    expect(lines[2]).toContain('"source":"print"')
    expect(lines[2]).not.toContain('Casamento Ana')

    // A change in the printer list logs again on poll.
    printers = [...printers, { name: 'Impressora Cabine', status: 0, workOffline: false, isDefault: false, driverName: 'DNP DS-RX1' }]
    await printer.status()
    expect(lines).toHaveLength(4)
    expect(lines[3]).toContain('"matchedQueue":"Impressora Cabine"')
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

  it('parses listResponseSchema with 0 and 1 items for usbDevices and dnpDrivers', () => {
    const empty = listResponseSchema.parse({ ok: true, printers: [], spoolerService: null, usbDevices: [], dnpDrivers: [] })
    expect(empty.ok).toBe(true)
    if (empty.ok) {
      expect(empty.usbDevices).toEqual([])
      expect(empty.dnpDrivers).toEqual([])
    }

    const single = listResponseSchema.parse({
      ok: true,
      printers: [{ name: 'DS-RX1', status: 0, workOffline: false }],
      spoolerService: { status: 'Running', startType: 'Automatic' },
      usbDevices: [{ name: 'USB Printing Support', manufacturer: 'DNP', deviceId: 'USB\\VID_1452&PID_9001\\1', vid: '1452', pid: '9001', status: 'OK', isDnp: true }],
      dnpDrivers: [{ name: 'DS-RX1', version: '3' }],
    })
    expect(single.ok).toBe(true)
    if (single.ok) {
      expect(single.usbDevices).toHaveLength(1)
      expect(single.dnpDrivers).toHaveLength(1)
    }
  })

  it.skipIf(process.platform !== 'win32')('serializes valid JSON arrays from real Windows PowerShell 5.1 dnp-helper.ps1 in fast and diagnostic modes', () => {
    const scriptPath = resolve(import.meta.dirname, 'dnp', 'dnp-helper.ps1')
    const stdout = execFileSync(
      'powershell.exe',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { input: '{"id":1,"action":"list"}\n{"id":2,"action":"list","diagnostics":true}\n', encoding: 'utf8', timeout: 20_000 },
    )
    const lines = stdout.split(/\r?\n/).filter((l) => l.startsWith('FMJ '))
    expect(lines).toHaveLength(2)

    for (const [index, line] of lines.entries()) {
      const envelope = parseResponseLine(line)
      expect(envelope?.id).toBe(index + 1)
      const parsed = listResponseSchema.parse(envelope?.payload)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) {
        expect(Array.isArray(parsed.printers)).toBe(true)
        expect(Array.isArray(parsed.usbDevices)).toBe(true)
        expect(Array.isArray(parsed.dnpDrivers)).toBe(true)
        expect(typeof parsed.durationMs).toBe('number')
      }
    }
  }, 30_000)
})
