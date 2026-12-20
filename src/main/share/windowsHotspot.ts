import { execFile } from 'node:child_process'
import { z } from 'zod'
import { windowsHotspotSchema, type WindowsHotspot } from '@shared/share'

/**
 * Reads the Windows Mobile Hotspot's name, passphrase and state through the WinRT tethering API
 * (DESIGN §17). Any connection profile will do, and the internet one is tried first: at a party there
 * is usually no internet. With `start`, a hotspot that is off is turned on first
 * (`StartTetheringAsync`, waited up to 15 s) and the state printed is the one after that attempt;
 * `started` says this run turned it on (so the app turns it off again on quit). `start` also turns off
 * Windows' "turn the hotspot off when no device is connected" timeout, which would drop it between guests
 * (best effort: Windows versions without it go on).
 * The output holds the passphrase, so neither it nor an error is ever logged.
 */
export function hotspotScript({ start = false }: { start?: boolean } = {}): string {
  return `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$start = $${start ? 'true' : 'false'}
$started = $false
$network = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$tethering = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$profiles = @($network::GetInternetConnectionProfile()) + @($network::GetConnectionProfiles()) | Where-Object { $_ }
if ($start) { try { $tethering::DisableNoConnectionsTimeout() } catch { } }
foreach ($candidate in $profiles) {
  try {
    $manager = $tethering::CreateFromConnectionProfile($candidate)
    $access = $manager.GetCurrentAccessPointConfiguration()
    if ($start -and [string]$manager.TetheringOperationalState -eq 'Off') {
      try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        $result = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
        $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
        $null = $asTask.MakeGenericMethod($result).Invoke($null, @($manager.StartTetheringAsync())).Wait(15000)
        $started = [string]$manager.TetheringOperationalState -eq 'On'
      } catch { }
    }
    @{ ssid = $access.Ssid; password = $access.Passphrase; state = [string]$manager.TetheringOperationalState; started = $started } | ConvertTo-Json -Compress
    exit 0
  } catch { }
}
'{"noProfile":true}'
`
}

const outputSchema = z.union([z.object({ noProfile: z.literal(true) }), z.object({ ssid: z.string(), password: z.string(), state: z.string(), started: z.boolean().optional() })])

/** Turns the script's JSON line into the IPC answer; anything unexpected is `failed`. */
export function parseHotspotOutput(stdout: string): WindowsHotspot {
  const failed: WindowsHotspot = { status: 'unavailable', reason: 'failed' }
  let json: unknown
  try {
    json = JSON.parse(stdout.trim())
  } catch {
    return failed
  }
  const output = outputSchema.safeParse(json)
  if (!output.success) return failed
  if ('noProfile' in output.data) return { status: 'unavailable', reason: 'no-profile' }
  const { ssid, password, state, started } = output.data
  const result = windowsHotspotSchema.safeParse({ status: 'ok', ssid, password, active: state === 'On', ...(started ? { started } : {}) })
  return result.success ? result.data : failed
}

function runPowerShell(script: string, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout, windowsHide: true, encoding: 'utf8' }, (error, stdout) =>
      error ? reject(new Error('PowerShell failed')) : resolve(stdout),
    )
  })
}

/**
 * The hotspot's name, passphrase and state; `start` also turns it on when it is off. PowerShell is
 * killed after 15 s (30 s with `start`), which answers `failed`.
 */
export async function readWindowsHotspot({
  platform = process.platform,
  start = false,
  run = runPowerShell,
}: { platform?: NodeJS.Platform; start?: boolean; run?: (script: string, timeout: number) => Promise<string> } = {}): Promise<WindowsHotspot> {
  if (platform !== 'win32') return { status: 'unavailable', reason: 'not-windows' }
  try {
    return parseHotspotOutput(await run(hotspotScript({ start }), start ? 30_000 : 15_000))
  } catch {
    return { status: 'unavailable', reason: 'failed' }
  }
}

/** Turns the hotspot off (`StopTetheringAsync`, waited up to 5 s). Prints nothing. */
export const STOP_HOTSPOT_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$network = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$tethering = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$result = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
$profiles = @($network::GetInternetConnectionProfile()) + @($network::GetConnectionProfiles()) | Where-Object { $_ }
foreach ($candidate in $profiles) {
  try {
    $manager = $tethering::CreateFromConnectionProfile($candidate)
    if ([string]$manager.TetheringOperationalState -ne 'Off') { $null = $asTask.MakeGenericMethod($result).Invoke($null, @($manager.StopTetheringAsync())).Wait(5000) }
    exit 0
  } catch { }
}
`

/**
 * On quit, the hotspot the app turned on at start goes off again (DESIGN §17). Best effort, never
 * rejects: PowerShell is killed after 6 s and the hotspot then simply stays on. Not a detached
 * process: Windows kills Node's children with the app, and a detached PowerShell has no console and
 * does not run the script.
 */
export async function stopWindowsHotspot({ platform = process.platform, run = runPowerShell }: { platform?: NodeJS.Platform; run?: (script: string, timeout: number) => Promise<string> } = {}): Promise<void> {
  if (platform !== 'win32') return
  await run(STOP_HOTSPOT_SCRIPT, 6_000).catch(() => undefined)
}
