import type { Server } from 'node:http'
import type { ShareState } from '@shared/ipc'
import { WINDOWS_HOTSPOT_IP, hasAddress, sharePageUrl, wifiQrText, type InterfaceAddress, type ShareSettings } from '@shared/share'
import { createShareRegistry, type SharedFile } from './registry'
import { startShareServer, stopServer } from './server'

export type ShareServiceDeps = {
  settings: ShareSettings
  interfaces: () => Record<string, readonly InterfaceAddress[] | undefined>
  /** The laptop's address on the Windows hotspot; E2E passes loopback for its fake hotspot. */
  hotspotIp?: string
  onChange: (state: ShareState) => void
  /** Writes the settings to `config.json`; runs in the same queue as the restart, so saves never interleave. */
  persist?: (settings: ShareSettings) => Promise<unknown>
  log?: (message: string, error?: unknown) => void
}

/**
 * Offline photo download (DESIGN §17): owns the token registry and the local server, restarts it
 * when the operator turns it on or off, and tells both windows the current round's link. The server
 * binds only the Windows hotspot address (or a `hostOverride` set by hand in `config.json`), never
 * every interface and never another network the laptop happens to be on, such as the home router.
 * `refreshNetwork` (a cheap timer in main) moves it when the hotspot address comes or goes, and retries
 * a failed bind: Windows shows the hotspot address a few seconds before it lets a server bind to it.
 */
export function createShareService(deps: ShareServiceDeps) {
  const registry = createShareRegistry()
  let settings = deps.settings
  let server: Server | null = null
  let host: string | null = null
  let error: ShareState['error'] = null
  let current: string | null = null
  let hotspotFailed = false
  let firewallBlocked = false
  /** A `refreshNetwork` restart is queued or running. */
  let refreshing = false
  /** The last listen failure logged, so a bind retried every 3 s logs once. */
  let logged: string | null = null
  /** Bumped on every saved change. */
  let revision = 0
  /** Bumped on every operator switch, so a hotspot sync that started earlier keeps the operator's choice. */
  let toggles = 0
  const hotspotIp = deps.hotspotIp ?? WINDOWS_HOTSPOT_IP
  /** Where the server should listen now: `null` when off or when the hotspot address is not up. */
  const target = () => (settings.enabled ? settings.hostOverride || (hasAddress(deps.interfaces(), hotspotIp) ? hotspotIp : null) : null)
  // One start/stop at a time: two quick saves never leave two servers on the port.
  let queue: Promise<unknown> = Promise.resolve()

  const state = (): ShareState => {
    const running = server !== null && host !== null
    const ssid = settings.wifi.ssid
    return {
      status: running ? 'running' : settings.enabled ? 'error' : 'off',
      error: running ? null : settings.enabled ? error : null,
      host,
      port: settings.port,
      ssid,
      wifiQr: settings.enabled && ssid ? wifiQrText(settings.wifi) : null,
      url: running && current && host ? sharePageUrl(host, settings.port, current) : null,
      hotspotFailed,
      firewallBlocked,
      revision,
    }
  }
  const emit = () => deps.onChange(state())

  async function restart(): Promise<void> {
    if (server) await stopServer(server)
    server = null
    error = null
    host = target()
    if (!settings.enabled) return
    if (!host) {
      error = 'no-address'
      return
    }
    try {
      server = await startShareServer({ registry }, host, settings.port)
      logged = null
    } catch (failure) {
      const code = (failure as NodeJS.ErrnoException).code
      error = code === 'EADDRINUSE' ? 'port-in-use' : 'failed'
      const what = `${host}:${settings.port} ${code}`
      if (logged !== what) deps.log?.(`share server could not listen on ${host}:${settings.port}`, failure)
      logged = what
    }
  }

  const run = (task: () => Promise<void>): Promise<ShareState> => {
    const next = queue.then(task).then(() => {
      emit()
      return state()
    })
    queue = next.catch(() => undefined)
    return next
  }

  return {
    state,
    settings: () => settings,
    start: () => run(restart),
    /**
     * The operator's switch: written, then the server restarts on it. Never refused (an old WPA
     * password in `config.json` must not lock the switch), and it clears the start-up hotspot notice.
     */
    setEnabled: (enabled: boolean) =>
      run(async () => {
        const next = { ...settings, enabled }
        await deps.persist?.(next)
        settings = next
        revision += 1
        toggles += 1
        hotspotFailed = false
        await restart()
      }),
    /** Pass to `syncWifi` the value read when the sync starts. */
    toggles: () => toggles,
    /**
     * The Windows hotspot sync, once the hotspot is on and has its address (DESIGN §17): saves its
     * Wi-Fi, clears a stale `hostOverride` and turns the share on (client, 2026-12-03: the operator
     * touches nothing), then always restarts the server so it binds the hotspot address. When the
     * operator used the switch since the sync started (`since`), the switch keeps the operator's value.
     */
    syncWifi: (wifi: ShareSettings['wifi'], since: number) =>
      run(async () => {
        const next: ShareSettings = { ...settings, enabled: toggles !== since ? settings.enabled : true, hostOverride: '', wifi }
        if (JSON.stringify(next) !== JSON.stringify(settings)) {
          await deps.persist?.(next)
          settings = next
          revision += 1
        }
        await restart()
      }),
    /** The hotspot address came or went: rebind or stop the server. Cheap; only queues a restart on a change. */
    refreshNetwork(): void {
      const want = target()
      if (refreshing || (want === host && (server !== null || want === null))) return
      refreshing = true
      void run(restart).finally(() => {
        refreshing = false
      })
    },
    /**
     * How the last hotspot sync went (app start or `Tentar de novo`); the operator's switch clears the
     * notice. `since` is `toggles()` when that sync started: a switch used meanwhile wins, so its result is dropped.
     */
    setHotspotFailed(failed: boolean, since?: number): void {
      if (since !== undefined && since !== toggles) return
      if (hotspotFailed === failed) return
      hotspotFailed = failed
      emit()
    },
    /** Whether Windows Defender Firewall currently blocks inbound access to the share port on Public/Private. */
    setFirewallBlocked(blocked: boolean): void {
      if (firewallBlocked === blocked) return
      firewallBlocked = blocked
      emit()
    },
    /** A montage was saved: it becomes the round's link. */
    publish(file: SharedFile): void {
      current = registry.add(file)
      emit()
    },
    /** Returns the download link for a montage (reusing its token if already registered), or `null` when the server is not running. */
    urlFor(file: SharedFile): string | null {
      if (server === null || host === null) return null
      const token = registry.add(file)
      return sharePageUrl(host, settings.port, token)
    },
    /** A new round: its link goes from the screens, but phones that have it can still download. */
    endRound(): void {
      if (current === null) return
      current = null
      emit()
    },
    /** The event ended (`Encerrar evento`): every round link stops working. */
    endEvent(): void {
      if (current === null && registry.size === 0) return
      registry.clear()
      current = null
      emit()
    },
    stop: () =>
      run(async () => {
        if (server) await stopServer(server)
        server = null
      }),
  }
}

export type ShareService = ReturnType<typeof createShareService>
