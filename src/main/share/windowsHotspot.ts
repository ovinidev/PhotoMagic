import { execFile } from 'node:child_process'
import { z } from 'zod'
import { windowsHotspotSchema, type WindowsHotspot } from '@shared/share'

/**
 * Reads the Windows Mobile Hotspot's name, passphrase and state through the WinRT tethering API
 * (DESIGN §17). Any connection profile will do, and the internet one is tried first: at a party there
 * is usually no internet. The output holds the passphrase, so neither it nor an error is ever logged.
 */
export const HOTSPOT_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$network = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$tethering = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$profiles = @($network::GetInternetConnectionProfile()) + @($network::GetConnectionProfiles()) | Where-Object { $_ }
foreach ($candidate in $profiles) {
  try {
    $manager = $tethering::CreateFromConnectionProfile($candidate)
    $access = $manager.GetCurrentAccessPointConfiguration()
    @{ ssid = $access.Ssid; password = $access.Passphrase; state = [string]$manager.TetheringOperationalState } | ConvertTo-Json -Compress
    exit 0
  } catch { }
}
'{"noProfile":true}'
`

const outputSchema = z.union([z.object({ noProfile: z.literal(true) }), z.object({ ssid: z.string(), password: z.string(), state: z.string() })])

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
  const { ssid, password, state } = output.data
  const result = windowsHotspotSchema.safeParse({ status: 'ok', ssid, password, active: state === 'On' })
  return result.success ? result.data : failed
}

function runPowerShell(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 15_000, windowsHide: true, encoding: 'utf8' }, (error, stdout) =>
      error ? reject(new Error('PowerShell failed')) : resolve(stdout),
    )
  })
}

export async function readWindowsHotspot({ platform = process.platform, run = runPowerShell }: { platform?: NodeJS.Platform; run?: (script: string) => Promise<string> } = {}): Promise<WindowsHotspot> {
  if (platform !== 'win32') return { status: 'unavailable', reason: 'not-windows' }
  try {
    return parseHotspotOutput(await run(HOTSPOT_SCRIPT))
  } catch {
    return { status: 'unavailable', reason: 'failed' }
  }
}
