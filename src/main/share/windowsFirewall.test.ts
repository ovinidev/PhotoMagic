import { execFileSync } from 'node:child_process'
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

describe.skipIf(process.platform !== 'win32')('rules scoped to an account', () => {
  const allow = "@{ Action = 1; LocalPorts = '8787' }"
  // Runs the real check script against a fake firewall, so no rule on this machine changes the result.
  const check = (...rules: string[]) => {
    const list = rules.map((rule) => `(New-FakeRule ${rule})`).join(',')
    const fake = `
function New-FakeRule($extra) {
  $rule = @{ Enabled = $true; Direction = 1; Profiles = 6; Protocol = 6; ServiceName = ''; ApplicationName = ''; LocalUserAuthorizedList = ''; LocalAppPackageId = '' }
  foreach ($key in $extra.Keys) { $rule[$key] = $extra[$key] }
  [pscustomobject]$rule
}
$fw = [pscustomobject]@{ Rules = @(${list}) }
$fw | Add-Member ScriptMethod FirewallEnabled { $true }
$fw | Add-Member ScriptMethod DefaultInboundAction { 0 }`
    const script = firewallCheckScript(8787).replace('$fw = New-Object -ComObject HNetCfg.FwPolicy2', () => fake)
    return parseFirewallCheckOutput(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8' }))
  }

  it('ignores a block rule for another account', () => {
    expect(check(allow, "@{ Action = 0; LocalPorts = ''; LocalUserAuthorizedList = 'O:LSD:(A;;CC;;;S-1-5-21-1-2-3-1003)' }")).toBe('allowed')
  }, 30_000)

  it('keeps a block rule for a group this account is in', () => {
    expect(check(allow, "@{ Action = 0; LocalUserAuthorizedList = 'O:LSD:(A;;CC;;;WD)' }")).toBe('blocked')
  }, 30_000)

  it('does not count an allow rule of a Store app', () => {
    expect(check("@{ Action = 1; LocalAppPackageId = 'S-1-15-2-1' }")).toBe('blocked')
  }, 30_000)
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
