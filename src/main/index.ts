import { networkInterfaces } from 'node:os'
import { app, BrowserWindow, type WebContents } from 'electron'
import type { DisplayFixture, SimulatedPrinterFlags } from '@shared/runtime'
import { readRuntimeFlags } from '@shared/runtime'
import { WINDOWS_HOTSPOT_IP, hasAddress, type WindowsHotspot } from '@shared/share'
import { renderFramedPhotos, renderSheet } from './compose/renderSheet'
import { broadcastGalleryChanged, broadcastPrinterStatus, broadcastSession, broadcastShareState, broadcastUpdateStatus, broadcastZoomState, registerIpcHandlers } from './ipc'
import { applyCameraFixture, restrictPermissions } from './media'
import { createPrinter, createPrinterMonitor, type Printer } from './print'
import { createFileLog, QR_LOG, readConfig, saveShare } from './persist'
import { createSession, saveFramedPhotos, saveMontage } from './session'
import { allowWindowsFirewall, checkWindowsFirewall, createHotspotWatch, createShareService, readWindowsHotspot, stopWindowsHotspot, syncWindowsHotspot } from './share'
import { createUpdater } from './updater'
import {
  createFixtureDisplaySource,
  createGuestWindow,
  createGuestWindowController,
  createOperatorWindow,
  createOperatorZoom,
  createScreenDisplaySource,
  type DisplaySource,
} from './windows'

const flags = readRuntimeFlags(process.env)

/**
 * Test hook, only under E2E, through `app.evaluate`: Playwright plugs, unplugs or rotates the
 * fixture TV, and changes what the simulated printer reports (paper back in before a retry).
 */
declare global {
  var __fotomagicaE2E:
    | { setDisplays: (fixture: DisplayFixture) => void; setPrinter: (next: Partial<SimulatedPrinterFlags>) => void }
    | undefined
}

// Chromium switches and the userData path must be set before `ready`.
applyCameraFixture(flags)
if (flags.e2e && flags.fixtures.paths.userData) app.setPath('userData', flags.fixtures.paths.userData)

// One photobooth per laptop: a second launch focuses the window that is already open.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  let operatorWindow: BrowserWindow | null = null
  let guestContents: WebContents | null = null
  const isGuestWindow = (contents: WebContents | null) =>
    contents !== null && guestContents !== null && !guestContents.isDestroyed() && contents === guestContents

  app.on('second-instance', () => {
    if (!operatorWindow) return
    if (operatorWindow.isMinimized()) operatorWindow.restore()
    operatorWindow.focus()
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  void app.whenReady().then(async () => {
    app.setAppUserModelId('com.fotomagica.desktop')

    const userData = app.getPath('userData')
    const qrLog = createFileLog(userData, QR_LOG)
    // Offline photo download over the event Wi-Fi (DESIGN §17); the Windows hotspot sync below turns it on.
    const share = createShareService({
      settings: (await readConfig(userData)).share,
      interfaces: flags.e2e && !flags.fixtures.hotspot ? () => ({}) : networkInterfaces,
      // E2E's fake hotspot lives on loopback, so the test can fetch the links; CI machines have no hotspot.
      hotspotIp: flags.e2e && flags.fixtures.hotspot ? '127.0.0.1' : WINDOWS_HOTSPOT_IP,
      onChange: broadcastShareState,
      persist: (next) => saveShare(userData, next),
      log: (message, error) => {
        console.warn(`[share] ${message}`, error)
        const detail = error instanceof Error ? (error.stack ?? error.message) : error !== undefined ? String(error) : ''
        qrLog('error', detail ? `${message}: ${detail}` : message)
      },
    })
    void share.start()
    // On every start, and on `Tentar de novo`, the Windows Mobile Hotspot is turned on, and once it has
    // its address the share Wi-Fi follows it with the share on (DESIGN §17). The start is never awaited:
    // PowerShell is killed after 30 s and startup goes on. One sync at a time: a click during the start
    // waits for it. E2E never touches the real hotspot: no sync at start, and `Tentar de novo` reads
    // `FOTOMAGICA_FAKE_HOTSPOT` instead.
    let starting: Promise<unknown> | null = null
    let startedHere = false
    let syncing: Promise<void> | null = null
    const fakeHotspot = flags.fixtures.hotspot
    const readHotspot = flags.e2e
      ? async (): Promise<WindowsHotspot> => (fakeHotspot ? { status: 'ok', ...fakeHotspot, active: true } : { status: 'unavailable', reason: 'failed' })
      : async (): Promise<WindowsHotspot> => {
          const read = readWindowsHotspot({ start: true })
          starting = read
          const hotspot = await read
          startedHere ||= hotspot.status === 'ok' && hotspot.started === true
          starting = null
          return hotspot
        }
    const syncHotspot = (): Promise<void> => {
      if (syncing) return syncing
      const since = share.toggles()
      return (syncing = syncWindowsHotspot({
        read: readHotspot,
        toggles: share.toggles,
        syncWifi: share.syncWifi,
        hotspotUp: () => flags.e2e || hasAddress(networkInterfaces(), WINDOWS_HOTSPOT_IP),
      })
        .then((result) => {
          if (result === 'failed') qrLog('error', 'hotspot sync failed')
          share.setHotspotFailed(result === 'failed', since)
        })
        .catch((err) => {
          qrLog('error', err instanceof Error ? (err.stack ?? err.message) : String(err))
          share.setHotspotFailed(true, since)
        })
        .finally(() => {
          syncing = null
        }))
    }
    const checkFirewall = async (): Promise<void> => {
      if (flags.e2e) return
      const status = await checkWindowsFirewall({ port: share.settings().port, appPath: process.execPath })
      if (status === 'blocked') qrLog('warn', `Windows Firewall is blocking inbound TCP port ${share.settings().port}`)
      share.setFirewallBlocked(status === 'blocked')
    }
    const allowFirewall = async (): Promise<void> => {
      if (flags.e2e) return
      const result = await allowWindowsFirewall({ port: share.settings().port, appPath: process.execPath })
      if (result === 'failed') qrLog('error', `failed to add Windows Firewall rule for port ${share.settings().port}`)
      await checkFirewall()
    }
    // `Tentar de novo` always runs a sync of its own, after any running one, so it turns sharing on
    // even when the operator switched it off during the start-up sync.
    const retryHotspot = async (): Promise<void> => {
      await syncing
      await syncHotspot()
      await checkFirewall()
    }
    // The hotspot can be turned off or on in Windows at any time: a cheap address check every 3 s (no
    // PowerShell) rebinds, retries a failed bind or stops the server, so the status says what the guests
    // get. When the operator turns the hotspot on in Windows after a failed sync, one sync reads its
    // name and password, so the TV gets the Wi-Fi QR. A hotspot that drops while sharing is on is turned
    // back on, so the QR codes keep working for the whole event.
    let hadHotspot = hasAddress(networkInterfaces(), WINDOWS_HOTSPOT_IP)
    const hotspotDropped = createHotspotWatch()
    const network = setInterval(() => {
      share.refreshNetwork()
      const has = !flags.e2e && hasAddress(networkInterfaces(), WINDOWS_HOTSPOT_IP)
      if (has && !hadHotspot && share.state().hotspotFailed) void syncHotspot()
      hadHotspot = has
      if (!flags.e2e && hotspotDropped({ up: has, settings: share.settings(), now: performance.now() })) {
        qrLog('warn', 'hotspot dropped: turning it back on')
        void syncHotspot()
      }
    }, 3_000)
    network.unref()
    if (!flags.e2e) {
      // Only a hotspot this session turned on goes off on quit; one that was already on stays. A quit
      // during the start waits for it, then stops it; the quit waits 6 s at most in all, then goes on.
      let quitting = false
      app.on('before-quit', (event) => {
        if (quitting || (!starting && !startedHere)) return
        quitting = true
        // Or the 3 s check would turn the hotspot on again while it is being turned off.
        clearInterval(network)
        event.preventDefault()
        const stop = (async () => {
          await starting
          if (startedHere) await stopWindowsHotspot()
        })()
        void Promise.race([stop, new Promise((resolve) => setTimeout(resolve, 6_000))]).finally(() => app.quit())
      })
      void syncHotspot()
      void checkFirewall()
    }
    app.on('will-quit', () => {
      clearInterval(network)
      void share.stop()
    })
    const printerHandle = createPrinter(flags, userData, app.getVersion())
    const printerMonitor = createPrinterMonitor({ printer: printerHandle.printer, intervalMs: printerHandle.pollMs, onChange: broadcastPrinterStatus })
    // After every send the line on both screens shows what the spooler says now, not 5 s later.
    const printer: Printer = {
      status: printerMonitor.refresh,
      inspect: printerHandle.printer.inspect,
      print: async (ticket) => {
        const result = await printerHandle.printer.print(ticket)
        void printerMonitor.refresh()
        return result
      },
    }
    app.on('will-quit', () => {
      printerMonitor.stop()
      printerHandle.dispose()
    })

    let displays: DisplaySource
    if (flags.e2e) {
      const fixture = createFixtureDisplaySource(flags.fixtures.displays)
      globalThis.__fotomagicaE2E = {
        setDisplays: fixture.set,
        setPrinter: (next) => {
          printerHandle.setSimulated?.(next)
          void printerMonitor.refresh()
        },
      }
      displays = fixture
    } else {
      displays = createScreenDisplaySource()
    }

    const tv = createGuestWindowController({
      displays,
      createWindow: () => {
        const guest = createGuestWindow({ fullscreen: !flags.e2e })
        guestContents = guest.window.webContents
        return guest
      },
    })

    const desktop = (flags.e2e && flags.fixtures.paths.desktop) || app.getPath('desktop')
    const logShare = (message: string, error: unknown) => console.error(`[share] ${message}`, error)
    const session = createSession({
      render: renderSheet,
      saveMontage: (folder, jpeg, originals, signal) => saveMontage(folder, jpeg, originals, undefined, logShare, signal),
      onSaved: (folder, saved, input, signal) => {
        broadcastGalleryChanged()
        share.publish(saved)
        // The guests' framed photos are cut while the sheet prints, never before it (DESIGN §17);
        // until they are on disk the server hands out the originals.
        void renderFramedPhotos(input)
          .then((photos) => signal.aborted ? [] : saveFramedPhotos(folder, saved.fileName, photos, logShare, signal))
          .catch((error: unknown) => logShare('could not cut the framed photos', error))
      },
      printer,
      onEventClosed: () => share.endEvent(),
      onChange: (state) => {
        if (state.kind === 'idle') {
          // An update downloaded during the event installs now that it ended (DESIGN §11).
          updater.installIfIdle()
        } else if (state.phase.kind === 'capturing') {
          share.endRound()
        }
        broadcastSession(state)
      },
      onError: (error) => console.error('[session] preview failed', error),
    })

    const updater = createUpdater({ flags, userData, onChange: broadcastUpdateStatus })
    // Laptop window only: the automatic factor for its size times the operator's saved zoom.
    const zoom = createOperatorZoom({ userData, onChange: broadcastZoomState })

    restrictPermissions(isGuestWindow)
    registerIpcHandlers({
      flags,
      tv,
      session,
      printerMonitor,
      printer,
      updateStatus: updater.status,
      zoom,
      share,
      syncHotspot: retryHotspot,
      allowFirewall,
      userData,
      desktop,
      isGuestWindow,
      guestContents: () => (guestContents && !guestContents.isDestroyed() ? guestContents : null),
    })

    operatorWindow = createOperatorWindow({ fitToScreen: !flags.e2e })
    zoom.attach(operatorWindow)
    operatorWindow.on('closed', () => {
      operatorWindow = null
      // The TV never outlives the laptop window: closing it ends the app.
      tv.close()
    })

    // The check runs only with no event open and a network (DESIGN §11); it never holds up startup.
    updater.checkOnStartup({ isEventOpen: session.isOpen })
  })
}
