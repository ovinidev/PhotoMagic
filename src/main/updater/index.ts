import { app, net } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { UpdateStatus } from '@shared/ipc'
import type { RuntimeFlags } from '@shared/runtime'
import { createUpdaterLogger } from './log'
import { nextUpdateStatus, shouldCheckForUpdates, shouldRestartToInstall, type UpdaterEvent } from './policy'

export type Updater = {
  /** What the laptop shows: `idle`, a download in progress, or an update waiting for the next quit. */
  status: () => UpdateStatus
  /**
   * The startup check through the GitHub provider (`publish` in electron-builder.yml). Runs only
   * when `shouldCheckForUpdates` allows; never awaited, never throws, never blocks startup.
   */
  checkOnStartup: (state: { isEventOpen: () => boolean }) => void
  /** Called when an event ends: a downloaded update installs now, with the app restarting itself. */
  installIfIdle: () => void
}

/** Lets the laptop show "reiniciando" for a moment before the window closes. */
const RESTART_DELAY_MS = 3_000

/**
 * Background auto-update (DESIGN §11). The download happens in the background. Once it is ready
 * and no event is open, the app closes, installs it silently and opens again by itself
 * (`quitAndInstall(silent, forceRunAfter)`); with an event open it waits for the event to end, so
 * it never interrupts a party. A quit before that still installs it. Errors go to `logs/updater.log`.
 */
export function createUpdater({
  flags,
  userData,
  onChange,
}: {
  flags: RuntimeFlags
  userData: string
  onChange: (status: UpdateStatus) => void
}): Updater {
  let current: UpdateStatus = { kind: 'idle' }
  let started = false
  let restarting = false
  let isEventOpen: () => boolean = () => true
  let log: (error: unknown) => void = () => {}

  const installIfIdle = () => {
    if (!shouldRestartToInstall({ status: current, eventOpen: isEventOpen(), restarting })) return
    restarting = true
    if (current.kind === 'ready') {
      current = { ...current, restarting: true }
      onChange(current)
    }
    setTimeout(() => {
      // The event may have started during the pause: then wait for it to end again.
      if (isEventOpen()) {
        restarting = false
        if (current.kind === 'ready') {
          current = { kind: 'ready', version: current.version }
          onChange(current)
        }
        return
      }
      try {
        autoUpdater.quitAndInstall(true, true)
      } catch (error) {
        log(error)
        restarting = false
      }
    }, RESTART_DELAY_MS)
  }

  const apply = (event: UpdaterEvent) => {
    const next = nextUpdateStatus(current, event)
    if (next === current) return
    current = next
    onChange(current)
  }

  return {
    status: () => current,
    installIfIdle,
    checkOnStartup: (state) => {
      if (started) return
      isEventOpen = state.isEventOpen
      const online = net.isOnline()
      if (!shouldCheckForUpdates({ packaged: app.isPackaged, e2e: flags.e2e, eventOpen: isEventOpen(), online })) return
      started = true

      const logger = createUpdaterLogger(userData)
      log = (error) => logger.error(error)
      autoUpdater.logger = logger
      autoUpdater.autoDownload = true
      // No "restart now?" question: with no event open the app restarts itself to install
      // (`installIfIdle`); a quit before that still installs it silently.
      autoUpdater.autoInstallOnAppQuit = true

      autoUpdater.on('update-available', (info) => apply({ kind: 'available', version: info.version }))
      autoUpdater.on('download-progress', (progress) => apply({ kind: 'progress', percent: progress.percent }))
      autoUpdater.on('update-downloaded', (info) => {
        apply({ kind: 'downloaded', version: info.version })
        installIfIdle()
      })
      autoUpdater.on('update-not-available', () => apply({ kind: 'not-available' }))
      // Losing the network mid-download is normal at an event: log it, show nothing.
      autoUpdater.on('error', (error) => {
        logger.error(error)
        apply({ kind: 'error' })
      })
      autoUpdater.checkForUpdates().catch((error: unknown) => {
        logger.error(error)
        apply({ kind: 'error' })
      })
    },
  }
}
