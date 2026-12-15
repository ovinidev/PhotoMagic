import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  EVENT_CONTRACT,
  INVOKE_CONTRACT,
  IPC_CHANNELS,
  SEND_CONTRACT,
  type EventChannel,
  type EventPayload,
  type FotomagicaApi,
  type InvokeChannel,
  type InvokeInput,
  type InvokeOutput,
  type SendChannel,
  type SendPayload,
  type Unsubscribe,
} from '@shared/ipc'

/** Validates the input before it leaves the renderer and the output before the renderer sees it. */
async function invoke<C extends InvokeChannel>(channel: C, input: InvokeInput<C>): Promise<InvokeOutput<C>> {
  const { input: inputSchema, output: outputSchema } = INVOKE_CONTRACT[channel]
  const result: unknown = await ipcRenderer.invoke(channel, inputSchema.parse(input))
  return outputSchema.parse(result) as InvokeOutput<C>
}

/** Validates before sending; an invalid payload throws in the renderer instead of reaching main. */
function send<C extends SendChannel>(channel: C, payload: SendPayload<C>): void {
  ipcRenderer.send(channel, SEND_CONTRACT[channel].parse(payload))
}

/** Subscribes to a main → renderer event. A payload that fails its schema never reaches the listener. */
function subscribe<C extends EventChannel>(channel: C, listener: (payload: EventPayload<C>) => void): Unsubscribe {
  const schema = EVENT_CONTRACT[channel]
  const handler = (_event: IpcRendererEvent, payload: unknown) => {
    const parsed = schema.safeParse(payload)
    if (parsed.success) listener(parsed.data as EventPayload<C>)
    else console.error(`[ipc] dropped invalid ${channel} event`, parsed.error.issues)
  }
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

const api: FotomagicaApi = {
  app: {
    getVersion: () => invoke(IPC_CHANNELS.appGetVersion, undefined),
    getDiskStorage: () => invoke(IPC_CHANNELS.appGetDiskStorage, undefined),
    downloadLogs: () => invoke(IPC_CHANNELS.appDownloadLogs, undefined),
  },
  display: {
    getState: () => invoke(IPC_CHANNELS.displayGetState, undefined),
    hideTv: () => invoke(IPC_CHANNELS.displayHideTv, undefined),
    showTv: () => invoke(IPC_CHANNELS.displayShowTv, undefined),
    onState: (listener) => subscribe(IPC_CHANNELS.displayState, listener),
  },
  camera: {
    getStatus: () => invoke(IPC_CHANNELS.cameraGetStatus, undefined),
    onStatus: (listener) => subscribe(IPC_CHANNELS.cameraStatus, listener),
    report: (status) => send(IPC_CHANNELS.cameraReport, status),
    getSelection: () => invoke(IPC_CHANNELS.cameraGetSelection, undefined),
    select: (camera) => invoke(IPC_CHANNELS.cameraSelect, { camera }),
    reportDevices: (report) => send(IPC_CHANNELS.cameraReportDevices, report),
    onSelection: (listener) => subscribe(IPC_CHANNELS.cameraSelection, listener),
  },
  template: {
    getAll: () => invoke(IPC_CHANNELS.templateGetAll, undefined),
    import: (input) => invoke(IPC_CHANNELS.templateImport, input),
  },
  layout: {
    get: () => invoke(IPC_CHANNELS.layoutGet, undefined),
    save: (input) => invoke(IPC_CHANNELS.layoutSave, input),
    getBoxes: () => invoke(IPC_CHANNELS.boxesGet, undefined),
    saveBoxes: (input) => invoke(IPC_CHANNELS.boxesSave, input),
  },
  event: {
    start: (input) => invoke(IPC_CHANNELS.eventStart, input),
    import: () => invoke(IPC_CHANNELS.eventImport, undefined),
    end: () => invoke(IPC_CHANNELS.eventEnd, undefined),
  },
  session: {
    getState: () => invoke(IPC_CHANNELS.sessionGetState, undefined),
    onState: (listener) => subscribe(IPC_CHANNELS.sessionState, listener),
    getPreview: () => invoke(IPC_CHANNELS.sessionGetPreview, undefined),
    getPhoto: (index) => invoke(IPC_CHANNELS.sessionGetPhoto, { index }),
    setTimer: (timer) => invoke(IPC_CHANNELS.sessionSetTimer, { timer }),
    adjustCopies: (delta) => invoke(IPC_CHANNELS.sessionAdjustCopies, { delta }),
    setFraming: (input) => invoke(IPC_CHANNELS.sessionSetFraming, input),
    cancel: () => invoke(IPC_CHANNELS.sessionCancel, undefined),
    discardLastPhoto: () => invoke(IPC_CHANNELS.sessionDiscardLastPhoto, undefined),
    print: () => invoke(IPC_CHANNELS.sessionPrint, undefined),
    reprint: () => invoke(IPC_CHANNELS.sessionReprint, undefined),
    newRound: () => invoke(IPC_CHANNELS.sessionNewRound, undefined),
    requestShutter: () => send(IPC_CHANNELS.sessionRequestShutter, undefined),
    onShutter: (listener) => subscribe(IPC_CHANNELS.sessionShutter, () => listener()),
    sendPhoto: (photo) => send(IPC_CHANNELS.sessionPhoto, photo),
  },
  webcam: {
    getState: () => invoke(IPC_CHANNELS.webcamGet, undefined),
    set: (values) => invoke(IPC_CHANNELS.webcamSet, { values }),
    report: (report) => send(IPC_CHANNELS.webcamReport, report),
    onState: (listener) => subscribe(IPC_CHANNELS.webcamState, listener),
  },
  gallery: {
    list: () => invoke(IPC_CHANNELS.galleryList, undefined),
    get: (input) => invoke(IPC_CHANNELS.galleryGet, input),
    reprint: (fileName) => invoke(IPC_CHANNELS.galleryReprint, { fileName }),
    getShare: (fileName) => invoke(IPC_CHANNELS.galleryGetShare, { fileName }),
    onChanged: (listener) => subscribe(IPC_CHANNELS.galleryChanged, () => listener()),
  },
  printer: {
    getStatus: () => invoke(IPC_CHANNELS.printerStatus, undefined),
    onStatus: (listener) => subscribe(IPC_CHANNELS.printerStatusChanged, listener),
    inspect: () => invoke(IPC_CHANNELS.printerInspect, undefined),
  },
  update: {
    getStatus: () => invoke(IPC_CHANNELS.updateGetStatus, undefined),
    onStatus: (listener) => subscribe(IPC_CHANNELS.updateStatus, listener),
  },
  zoom: {
    get: () => invoke(IPC_CHANNELS.zoomGet, undefined),
    step: (step) => invoke(IPC_CHANNELS.zoomStep, { step }),
    onState: (listener) => subscribe(IPC_CHANNELS.zoomState, listener),
  },
  share: {
    setEnabled: (enabled) => invoke(IPC_CHANNELS.shareSetEnabled, enabled),
    getState: () => invoke(IPC_CHANNELS.shareGetState, undefined),
    syncHotspot: () => invoke(IPC_CHANNELS.shareSyncHotspot, undefined),
    allowFirewall: () => invoke(IPC_CHANNELS.shareAllowFirewall, undefined),
    onState: (listener) => subscribe(IPC_CHANNELS.shareState, listener),
  },
}

contextBridge.exposeInMainWorld('fotomagica', api)
