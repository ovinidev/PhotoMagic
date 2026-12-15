import { mkdir, readdir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { BrowserWindow, dialog, type WebContents } from 'electron'
import { EVENTS_ROOT_FOLDER, checkEventName, eventNameFromFolder, isEventFolderEntries } from '@shared/files'
import { defaultFixedBoxes } from '@shared/layout'
import { IPC_CHANNELS, type EventImportResult, type EventStartResult, type SessionState } from '@shared/ipc'
import { detectTemplateBoxes } from '../compose/detectBoxes'
import { importTemplate, listTemplates, readConfig, readTemplate, saveBoxes, saveLayout } from '../persist'
import type { Session } from '../session'
import type { GuestWindowController } from '../windows'
import { broadcast, handleInvoke, handleSend, sendTo } from './handle'

export type EventDeps = {
  tv: GuestWindowController
  session: Session
  /** Electron's `userData` (or the E2E folder). */
  userData: string
  /** `app.getPath('desktop')` (or the E2E folder): the event folder is `<desktop>/Foto mágica/<name>` (RF02). */
  desktop: string
  isGuestWindow: (contents: WebContents) => boolean
  guestContents: () => WebContents | null
  /** Optional override for picking an existing event folder (used in tests). */
  pickEventFolder?: (defaultPath: string, sender: WebContents) => Promise<string | null>
}

async function defaultPickEventFolder(defaultPath: string, sender: WebContents): Promise<string | null> {
  const parent = BrowserWindow.fromWebContents(sender)
  const options: Electron.OpenDialogOptions = {
    title: 'Importar evento',
    defaultPath,
    properties: ['openDirectory'],
  }
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0] ?? null
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

async function isValidEventFolder(folder: string, eventsRoot: string): Promise<boolean> {
  try {
    const info = await stat(folder)
    if (!info.isDirectory()) return false
    const entries = await readdir(folder)
    // Before the first print, only a valid direct child of the events root can be an empty event.
    if (entries.length === 0) return checkEventName(relative(eventsRoot, folder)).ok
    return isEventFolderEntries(entries)
  } catch {
    return false
  }
}

/** `template:*`, `event:*` and `session:*` (DESIGN §4): main owns the event and the round. */
export function registerEventHandlers(deps: EventDeps): void {
  const { tv, session } = deps
  const pickEventFolder = deps.pickEventFolder ?? defaultPickEventFolder

  handleInvoke(IPC_CHANNELS.templateGetAll, () => listTemplates(deps.userData))
  handleInvoke(IPC_CHANNELS.templateImport, ({ fileName, bytes }) => importTemplate(deps.userData, fileName, bytes))

  handleInvoke(IPC_CHANNELS.layoutGet, async () => [...(await readConfig(deps.userData)).layout])
  handleInvoke(IPC_CHANNELS.layoutSave, async ({ slots }) => {
    // The editor does not open while an event runs (PRD §6.3); main refuses the write as well.
    if (session.isOpen()) return { ok: false, reason: 'event-open' }
    try {
      return { ok: true, slots: [...(await saveLayout(deps.userData, slots)).layout] }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  })

  /** The default fixed boxes: the template's dark boxes, else the seed (DESIGN §6). */
  const defaultBoxes = async () => {
    const template = await readTemplate(deps.userData)
    const detected = template ? await detectTemplateBoxes(template.bytes).catch(() => null) : null
    return defaultFixedBoxes(detected)
  }

  handleInvoke(IPC_CHANNELS.boxesGet, async () => {
    const { boxes } = await readConfig(deps.userData)
    const defaults = await defaultBoxes()
    return { boxes: boxes ?? defaults, defaults }
  })
  handleInvoke(IPC_CHANNELS.boxesSave, async ({ boxes }) => {
    if (session.isOpen()) return { ok: false, reason: 'event-open' }
    try {
      await saveBoxes(deps.userData, boxes)
      return { ok: true }
    } catch {
      return { ok: false, reason: 'failed' }
    }
  })

  const startSessionForFolder = async (name: string, folder: string) => {
    const template = await readTemplate(deps.userData)
    const config = await readConfig(deps.userData)
    // The fixed boxes (DESIGN §6): the operator's own for this template, else the template's dark
    // boxes when it has one per slot, else the seed's (`null`).
    const boxes = config.boxes ?? (template ? await detectTemplateBoxes(template.bytes).catch(() => null) : null)
    return session.start({ name, folder, slots: [...config.layout], template: template?.bytes ?? null, boxes })
  }

  handleInvoke(IPC_CHANNELS.eventStart, async ({ name }): Promise<EventStartResult> => {
    if (session.isOpen()) return { ok: false, reason: 'already-open' }
    const checked = checkEventName(name)
    if (!checked.ok) return { ok: false, reason: 'invalid-name' }

    // The TV first: with no TV the event does not start and no folder appears (RF04).
    const opened = tv.open()
    if (!opened.ok) {
      // A TV that went away right after opening leaves a hidden window; do not keep it around.
      if (opened.state.tv.kind !== 'closed') tv.close()
      return { ok: false, reason: opened.reason }
    }
    const folder = join(deps.desktop, EVENTS_ROOT_FOLDER, checked.name)
    try {
      // Creates `<desktop>/Foto mágica/<name>` recursively and reuses existing folders without touching files (RF02).
      await mkdir(folder, { recursive: true })
    } catch {
      tv.close()
      return { ok: false, reason: 'folder-failed' }
    }
    return { ok: true, session: await startSessionForFolder(checked.name, folder) }
  })

  handleInvoke(IPC_CHANNELS.eventImport, async (_input, event): Promise<EventImportResult> => {
    if (session.isOpen()) return { ok: false, reason: 'already-open' }
    const eventsRoot = join(deps.desktop, EVENTS_ROOT_FOLDER)
    const defaultPath = (await isDirectory(eventsRoot)) ? eventsRoot : deps.desktop
    const folder = await pickEventFolder(defaultPath, event.sender)
    if (!folder) return { ok: false, reason: 'cancelled' }

    const name = eventNameFromFolder(folder)
    if (!name || !(await isValidEventFolder(folder, eventsRoot))) {
      return { ok: false, reason: 'invalid-folder' }
    }

    const opened = tv.open()
    if (!opened.ok) {
      if (opened.state.tv.kind !== 'closed') tv.close()
      return { ok: false, reason: opened.reason }
    }
    return { ok: true, session: await startSessionForFolder(name, folder) }
  })

  handleInvoke(IPC_CHANNELS.eventEnd, () => {
    tv.close()
    return session.end()
  })

  // The TV window gone for any reason ends the event: the round lives with the camera.
  tv.onChange((state) => {
    if (state.tv.kind === 'closed' && session.isOpen()) session.end()
  })

  handleInvoke(IPC_CHANNELS.sessionGetState, () => session.state())
  handleInvoke(IPC_CHANNELS.sessionGetPreview, () => session.preview())
  handleInvoke(IPC_CHANNELS.sessionGetPhoto, ({ index }) => session.photo(index))
  handleInvoke(IPC_CHANNELS.sessionSetTimer, ({ timer }) => session.setTimer(timer))
  handleInvoke(IPC_CHANNELS.sessionAdjustCopies, ({ delta }) => session.adjustCopies(delta))
  handleInvoke(IPC_CHANNELS.sessionSetFraming, ({ slotId, framing }) => session.setFraming(slotId, framing))
  handleInvoke(IPC_CHANNELS.sessionCancel, () => session.cancel())
  handleInvoke(IPC_CHANNELS.sessionDiscardLastPhoto, () => session.discardLastPhoto())
  handleInvoke(IPC_CHANNELS.sessionPrint, () => session.print())
  handleInvoke(IPC_CHANNELS.sessionReprint, () => session.reprint())
  handleInvoke(IPC_CHANNELS.sessionNewRound, () => session.newRound())

  handleSend(IPC_CHANNELS.sessionPhoto, ({ index, jpeg }, event) => {
    if (!deps.isGuestWindow(event.sender)) return
    session.addPhoto(index, jpeg)
  })

  // The laptop's shutter runs the TV's own path, timer included (DESIGN §4).
  handleSend(IPC_CHANNELS.sessionRequestShutter, (_payload, event) => {
    if (deps.isGuestWindow(event.sender) || !session.isOpen()) return
    const guest = deps.guestContents()
    if (guest) sendTo(guest, IPC_CHANNELS.sessionShutter, {})
  })
}

/** Pushes every session change to both windows. */
export function broadcastSession(state: SessionState): void {
  broadcast(IPC_CHANNELS.sessionState, state)
}
