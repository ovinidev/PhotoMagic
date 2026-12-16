import { execFile } from 'node:child_process'
import { z } from 'zod'

/** Display name of the inbound Windows Defender Firewall rule for the local photo server. */
export const FIREWALL_RULE_NAME = 'Foto Magica photo'

export type FirewallStatus = 'allowed' | 'blocked' | 'unknown'
export type FirewallAllowResult = 'ok' | 'failed' | 'skipped'

const escapePsSingleQuoted = (value: string) => value.replace(/'/g, "''")

const isValidPort = (port: number) => Number.isInteger(port) && port >= 1 && port <= 65535

/**
 * Checks whether Windows Defender Firewall allows inbound TCP traffic on `port` across both
 * Public (Windows Mobile Hotspot's default profile) and Private profiles (DESIGN §17). Uses the
 * `HNetCfg.FwPolicy2` COM object (~130 ms, no admin required) and respects explicit Block rules
 * that Windows creates when a user dismisses or allows only Private on the first-run firewall prompt.
 */
export function firewallCheckScript(port: number, appPath = ''): string {
  const safePort = isValidPort(port) ? port : 8787
  const safeAppPath = escapePsSingleQuoted(appPath)
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$port = ${safePort}
$appPath = '${safeAppPath}'
$fw = New-Object -ComObject HNetCfg.FwPolicy2
function Test-PortMatch([string]$ports, [int]$target) {
  if ([string]::IsNullOrWhiteSpace($ports) -or $ports -eq '*') { return $true }
  foreach ($part in ($ports -split ',')) {
    $p = $part.Trim()
    if ($p -eq [string]$target) { return $true }
    if ($p -match '^(\\d+)-(\\d+)$' -and $target -ge [int]$Matches[1] -and $target -le [int]$Matches[2]) { return $true }
  }
  return $false
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$mySids = @($identity.User.Value) + @($identity.Groups | ForEach-Object { $_.Value })
# A rule can be scoped to other accounts (Codex's sandbox block rule) or to a Store app: it never applies to this app.
function Test-RuleApplies($r) {
  if (-not [string]::IsNullOrWhiteSpace($r.LocalAppPackageId)) { return $false }
  if ([string]::IsNullOrWhiteSpace($r.LocalUserAuthorizedList)) { return $true }
  $sd = New-Object Security.AccessControl.RawSecurityDescriptor($r.LocalUserAuthorizedList)
  foreach ($ace in $sd.DiscretionaryAcl) {
    if ($mySids -contains $ace.SecurityIdentifier.Value) { return ([string]$ace.AceQualifier -eq 'AccessAllowed') }
  }
  return $false
}
function Test-ProfileBlocked([int]$profileBit) {
  if (-not $fw.FirewallEnabled($profileBit)) { return $false }
  $hasAllow = $fw.DefaultInboundAction($profileBit) -eq 1
  foreach ($r in $fw.Rules) {
    if (-not $r.Enabled -or $r.Direction -ne 1) { continue }
    if (($r.Profiles -band $profileBit) -eq 0) { continue }
    if ($r.Protocol -ne 6 -and $r.Protocol -ne 256) { continue }
    if (-not [string]::IsNullOrWhiteSpace($r.ServiceName)) { continue }
    if (-not (Test-PortMatch $r.LocalPorts $port)) { continue }
    if (-not (Test-RuleApplies $r)) { continue }
    if (-not [string]::IsNullOrWhiteSpace($r.ApplicationName)) {
      if ([string]::IsNullOrWhiteSpace($appPath)) { continue }
      $expanded = [System.Environment]::ExpandEnvironmentVariables($r.ApplicationName)
      if ($expanded -ine $appPath) { continue }
    }
    if ($r.Action -eq 0) { return $true }
    if ($r.Action -eq 1) { $hasAllow = $true }
  }
  return (-not $hasAllow)
}
$pubBlocked = Test-ProfileBlocked 4
$privBlocked = Test-ProfileBlocked 2
@{ allowed = (-not $pubBlocked -and -not $privBlocked); publicBlocked = $pubBlocked; privateBlocked = $privBlocked } | ConvertTo-Json -Compress
`
}

const checkOutputSchema = z.object({
  allowed: z.boolean(),
})

/** Parses stdout from `firewallCheckScript`; malformed output is `unknown` so it never false-alarms. */
export function parseFirewallCheckOutput(stdout: string): FirewallStatus {
  let json: unknown
  try {
    json = JSON.parse(stdout.trim())
  } catch {
    return 'unknown'
  }
  const parsed = checkOutputSchema.safeParse(json)
  if (!parsed.success) return 'unknown'
  return parsed.data.allowed ? 'allowed' : 'blocked'
}

/**
 * Elevated PowerShell 5.1 script that idempotently allows inbound TCP on `port` for Private and
 * Public profiles and removes any conflicting inbound Block rule for `appPath` (which would
 * otherwise override an Allow rule in Windows Defender Firewall).
 */
export function firewallAllowInnerScript(port: number, appPath = ''): string {
  const safePort = isValidPort(port) ? port : 8787
  const safeAppPath = escapePsSingleQuoted(appPath)
  const safeRuleName = escapePsSingleQuoted(FIREWALL_RULE_NAME)
  return `
$ErrorActionPreference = 'Stop'
$port = ${safePort}
$ruleName = '${safeRuleName}'
$appPath = '${safeAppPath}'
Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
if (-not [string]::IsNullOrWhiteSpace($appPath)) {
  $fw = New-Object -ComObject HNetCfg.FwPolicy2
  $toRemove = @()
  foreach ($r in $fw.Rules) {
    if ($r.Enabled -and $r.Direction -eq 1 -and $r.Action -eq 0 -and -not [string]::IsNullOrWhiteSpace($r.ApplicationName)) {
      if ([System.Environment]::ExpandEnvironmentVariables($r.ApplicationName) -ieq $appPath) {
        $toRemove += $r.Name
      }
    }
  }
  foreach ($name in $toRemove) {
    $fw.Rules.Remove($name)
  }
}
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private,Public | Out-Null
`
}

/**
 * Runs `firewallAllowInnerScript` directly when already elevated, or via a single UAC prompt
 * (`Start-Process -Verb RunAs -Wait`) using `-EncodedCommand` so paths with spaces or accents
 * (like `Foto Mágica.exe`) never break quoting.
 */
export function firewallAllowLauncherScript(port: number, appPath = ''): string {
  const inner = firewallAllowInnerScript(port, appPath)
  const encoded = Buffer.from(inner, 'utf16le').toString('base64')
  return `
$ErrorActionPreference = 'Stop'
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
${inner}
  exit 0
}
$proc = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-NonInteractive', '-EncodedCommand', '${encoded}') -Verb RunAs -Wait -WindowStyle Hidden -PassThru
exit $proc.ExitCode
`
}

function runPowerShell(script: string, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true, encoding: 'utf8' }, (error, stdout) =>
      error ? reject(new Error('PowerShell failed')) : resolve(stdout),
    )
  })
}

export async function checkWindowsFirewall({
  port,
  appPath = '',
  platform = process.platform,
  run = runPowerShell,
}: {
  port: number
  appPath?: string
  platform?: NodeJS.Platform
  run?: (script: string, timeout: number) => Promise<string>
}): Promise<FirewallStatus> {
  if (platform !== 'win32') return 'allowed'
  if (!isValidPort(port)) return 'unknown'
  try {
    return parseFirewallCheckOutput(await run(firewallCheckScript(port, appPath), 10_000))
  } catch {
    return 'unknown'
  }
}

export async function allowWindowsFirewall({
  port,
  appPath = '',
  platform = process.platform,
  run = runPowerShell,
}: {
  port: number
  appPath?: string
  platform?: NodeJS.Platform
  run?: (script: string, timeout: number) => Promise<string>
}): Promise<FirewallAllowResult> {
  if (platform !== 'win32') return 'skipped'
  if (!isValidPort(port)) return 'failed'
  try {
    await run(firewallAllowLauncherScript(port, appPath), 60_000)
    return 'ok'
  } catch {
    return 'failed'
  }
}
