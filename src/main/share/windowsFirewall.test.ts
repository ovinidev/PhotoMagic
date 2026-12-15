import { describe, expect, it, vi } from 'vitest'
import {
  FIREWALL_RULE_NAME,
  allowWindowsFirewall,
  checkWindowsFirewall,
  firewallAllowInnerScript,
  firewallAllowLauncherScript,
  firewallCheckScript,
  parseFirewallCheckOutput,
} from './windowsFirewall'

describe('parseFirewallCheckOutput', () => {
  it('reads allowed=true and allowed=false', () => {
    expect(parseFirewallCheckOutput('{"allowed":true,"publicBlocked":false,"privateBlocked":false}\r\n')).toBe('allowed')
    expect(parseFirewallCheckOutput('{"allowed":false,"publicBlocked":true,"privateBlocked":false}')).toBe('blocked')
  })

  it('returns unknown for malformed or unexpected output', () => {
    expect(parseFirewallCheckOutput('')).toBe('unknown')
    expect(parseFirewallCheckOutput('not json')).toBe('unknown')
    expect(parseFirewallCheckOutput('{"allowed":"yes"}')).toBe('unknown')
  })
})

describe('firewall scripts', () => {
  it('escapes single quotes in appPath and includes the port and rule name', () => {
    const check = firewallCheckScript(8787, "C:\\Users\\O'Neil\\Foto Mágica.exe")
    expect(check).toContain('$port = 8787')
    expect(check).toContain("$appPath = 'C:\\Users\\O''Neil\\Foto Mágica.exe'")

    const inner = firewallAllowInnerScript(8787, "C:\\Users\\O'Neil\\Foto Mágica.exe")
    expect(inner).toContain(`$ruleName = '${FIREWALL_RULE_NAME}'`)
    expect(inner).toContain('-Profile Private,Public')
    expect(inner).toContain("$appPath = 'C:\\Users\\O''Neil\\Foto Mágica.exe'")

    const launcher = firewallAllowLauncherScript(8787, 'C:\\Program Files\\Foto Mágica.exe')
    expect(launcher).toContain('-Verb RunAs')
    expect(launcher).toContain('-EncodedCommand')
  })
})

describe('checkWindowsFirewall', () => {
  it('returns allowed without running PowerShell outside Windows', async () => {
    const run = vi.fn()
    expect(await checkWindowsFirewall({ port: 8787, platform: 'linux', run })).toBe('allowed')
    expect(run).not.toHaveBeenCalled()
  })

  it('returns blocked when PowerShell reports allowed=false', async () => {
    const run = vi.fn().mockResolvedValue('{"allowed":false}')
    expect(await checkWindowsFirewall({ port: 8787, platform: 'win32', run })).toBe('blocked')
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('returns unknown when PowerShell fails or port is invalid', async () => {
    const run = vi.fn().mockRejectedValue(new Error('timeout'))
    expect(await checkWindowsFirewall({ port: 8787, platform: 'win32', run })).toBe('unknown')
    expect(await checkWindowsFirewall({ port: 0, platform: 'win32', run })).toBe('unknown')
  })

  it.skipIf(process.platform !== 'win32')(
    'runs cleanly in real Windows PowerShell 5.1 and parses valid JSON',
    async () => {
      const status = await checkWindowsFirewall({ port: 8787, appPath: process.execPath })
      expect(['allowed', 'blocked']).toContain(status)
    },
    30_000,
  )
})

describe('allowWindowsFirewall', () => {
  it('skips outside Windows', async () => {
    const run = vi.fn()
    expect(await allowWindowsFirewall({ port: 8787, platform: 'darwin', run })).toBe('skipped')
    expect(run).not.toHaveBeenCalled()
  })

  it('returns ok when the elevated launcher succeeds and failed when cancelled or invalid', async () => {
    const okRun = vi.fn().mockResolvedValue('')
    expect(await allowWindowsFirewall({ port: 8787, platform: 'win32', run: okRun })).toBe('ok')
    expect(okRun).toHaveBeenCalledTimes(1)

    const cancelledRun = vi.fn().mockRejectedValue(new Error('UAC cancelled'))
    expect(await allowWindowsFirewall({ port: 8787, platform: 'win32', run: cancelledRun })).toBe('failed')
    expect(await allowWindowsFirewall({ port: -1, platform: 'win32', run: okRun })).toBe('failed')
  })
})
