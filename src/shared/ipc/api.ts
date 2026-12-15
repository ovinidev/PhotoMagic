import type { GuideBox, PhotoIndex, Slot } from '../layout'
import type { PrinterReport } from '../printerSettings'
import type { CameraPreference } from '../capture'
import type { WebcamValues } from '../webcam'
import type {
  AppVersion,
  DiskStorage,
  BoxesSaveResult,
  FixedBoxes,
  CameraReportDevices,
  CameraSelectionState,
  CameraStatus,
  DisplayState,
  EventImportResult,
  EventStartInput,
  EventStartResult,
  GalleryGetInput,
  GalleryImage,
  GalleryList,
  GalleryReprintResult,
  GalleryShare,
  LayoutSaveInput,
  LayoutSaveResult,
  DownloadLogsResult,
  PrinterStatus,
  SessionPhoto,
  SessionPreview,
  SessionState,
  SetFramingInput,
  TemplateImportInput,
  TemplateImportResult,
  Templates,
  Timer,
  UpdateStatus,
  ZoomState,
  ShareState,
  WebcamReport,
  WebcamState,
} from './schemas'

/** Stops a subscription made with one of the `on…` methods. */
export type Unsubscribe = () => void

/** Shape of `window.fotomagica`, the only bridge from a renderer to the main process. */
export type FotomagicaApi = {
  app: {
    getVersion: () => Promise<AppVersion>
    /** Free and total bytes on the drive where photos are saved, or `null` if unreadable. */
    getDiskStorage: () => Promise<DiskStorage>
    /** Laptop only: bundles printer and QR error logs into a single file and saves it. */
    downloadLogs: () => Promise<DownloadLogsResult>
  }
  display: {
    /** Monitor choice for the TV and the TV window state. */
    getState: () => Promise<DisplayState>
    /** TV only: the two-finger hold hides the TV window; the event and the round go on. */
    hideTv: () => Promise<DisplayState>
    /** Laptop only: puts a hidden TV window back on the TV. */
    showTv: () => Promise<DisplayState>
    /** Pushed on every monitor added, removed or changed, and on every TV window change. */
    onState: (listener: (state: DisplayState) => void) => Unsubscribe
  }
  camera: {
    getStatus: () => Promise<CameraStatus>
    onStatus: (listener: (status: CameraStatus) => void) => Unsubscribe
    /** TV window only: reports its camera state. Main ignores it from any other window. */
    report: (status: CameraStatus) => void
    /** Available video inputs reported by the TV, the active camera, and the persisted preference. */
    getSelection: () => Promise<CameraSelectionState>
    /** Persists the operator's chosen camera and notifies both windows so the TV switches live. */
    select: (camera: CameraPreference | null) => Promise<CameraSelectionState>
    /** TV window only: reports the available video inputs and the currently open deviceId. */
    reportDevices: (report: CameraReportDevices) => void
    onSelection: (listener: (state: CameraSelectionState) => void) => Unsubscribe
  }
  template: {
    /** The stored template, or `null` (PRD §6.1). */
    getAll: () => Promise<Templates>
    /** Stores a 1844×1240 PNG or JPEG as the template, or says why not (RF01). */
    import: (input: TemplateImportInput) => Promise<TemplateImportResult>
  }
  layout: {
    /** The saved layout, or the PRD seeds on first run (RF03). */
    get: () => Promise<Slot[]>
    /** Writes the layout, once per gesture, on release (DESIGN §7). Refused while an event runs. */
    save: (input: LayoutSaveInput) => Promise<LayoutSaveResult>
    /** The fixed boxes for the current template, and their defaults (DESIGN §6). */
    getBoxes: () => Promise<FixedBoxes>
    /** Writes the fixed boxes, on release. Refused while an event runs. */
    saveBoxes: (input: { boxes: GuideBox[] }) => Promise<BoxesSaveResult>
  }
  event: {
    /** Checks the name and the template, opens the TV and creates or reuses `Desktop\<name>` (RF01, RF02, RF04). */
    start: (input: EventStartInput) => Promise<EventStartResult>
    /** Picks an existing event folder (starting on Desktop) and resumes it. */
    import: () => Promise<EventImportResult>
    /** Closes the TV and forgets the unprinted round (RF16). */
    end: () => Promise<SessionState>
  }
  session: {
    getState: () => Promise<SessionState>
    /** Pushed to both windows on every change of the event or its round. */
    onState: (listener: (state: SessionState) => void) => Unsubscribe
    /** The current montage preview JPEG and its revision. */
    getPreview: () => Promise<SessionPreview>
    /** One capture of the current round (upright, mirrored), or `null`; the laptop draws the framing drag with it. */
    getPhoto: (index: PhotoIndex) => Promise<Uint8Array | null>
    setTimer: (timer: Timer) => Promise<SessionState>
    adjustCopies: (delta: 1 | -1) => Promise<SessionState>
    /** Pan, zoom and rotation of one filled slot of the round, before the montage is saved (RF09). */
    setFraming: (input: SetFramingInput) => Promise<SessionState>
    /** `Cancelar`: discards the round, no file (RF10). */
    cancel: () => Promise<SessionState>
    /** Discards the last captured photo of the current round so it can be retaken. */
    discardLastPhoto: () => Promise<SessionState>
    /** `Imprimir`: composes, writes `HH-mm-ss.jpg`, sends it to the printer (RF11, RF12). */
    print: () => Promise<SessionState>
    /** `Imprimir novamente`: resends the same JPG with the current copies (RF13). */
    reprint: () => Promise<SessionState>
    /** `Nova rodada`: back to the first capture (RF13). */
    newRound: () => Promise<SessionState>
    /** Laptop: asks main to run the TV's shutter, timer included (RF06). */
    requestShutter: () => void
    /** TV only: main runs the shutter (the laptop asked for it). */
    onShutter: (listener: () => void) => Unsubscribe
    /** TV only: delivers photo `index`, already rotated and mirrored. Main ignores other windows. */
    sendPhoto: (photo: SessionPhoto) => void
  }
  webcam: {
    /** Saved values, the camera's last advertised controls, and whether the TV has it open (RF15). */
    getState: () => Promise<WebcamState>
    /** Saves the values (both windows write the same state); the TV applies them to the camera. */
    set: (values: WebcamValues) => Promise<WebcamState>
    /** TV only: the open camera's capabilities, or `null` when it is not open. */
    report: (report: WebcamReport) => void
    /** Pushed to both windows on every change. */
    onState: (listener: (state: WebcamState) => void) => Unsubscribe
  }
  gallery: {
    /** The event folder's montages, newest first; only the app's `HH-mm-ss.jpg` files (RF14). */
    list: () => Promise<GalleryList>
    /** One montage, as the file or as a thumbnail. */
    get: (input: GalleryGetInput) => Promise<GalleryImage>
    /** `Imprimir novamente` from the gallery menu: resends that file, one copy. */
    reprint: (fileName: string) => Promise<GalleryReprintResult>
    /** Download QR link for one montage (reuses the local share server token). */
    getShare: (fileName: string) => Promise<GalleryShare>
    /** Pushed after a montage is written in the event folder. */
    onChanged: (listener: () => void) => Unsubscribe
  }
  printer: {
    /** The DS-RX1 as the spooler reports it now (DESIGN §10). */
    getStatus: () => Promise<PrinterStatus>
    /** Pushed to both windows whenever the reported state changes. */
    onStatus: (listener: (status: PrinterStatus) => void) => Unsubscribe
    /** Laptop only: saves them; the next print uses them. */
    /** Reads the queue and its saved Windows printing preferences; changes nothing. */
    inspect: () => Promise<PrinterReport>
  }
  update: {
    /** Background auto-update (DESIGN §11): a download in progress or one that installs on quit. */
    getStatus: () => Promise<UpdateStatus>
    /** Pushed whenever the update status changes. */
    onStatus: (listener: (status: UpdateStatus) => void) => Unsubscribe
  }
  zoom: {
    /** The laptop window zoom: automatic factor, the operator's zoom and their product (DESIGN §3). */
    get: () => Promise<ZoomState>
    /** One operator step (Ctrl + / Ctrl − / Ctrl 0); saved on this computer. */
    step: (step: 'in' | 'out' | 'reset') => Promise<ZoomState>
    /** Pushed when the window is resized or the operator zooms. */
    onState: (listener: (state: ZoomState) => void) => Unsubscribe
  }
  share: {
    /** The `Mostrar QR code` switch (DESIGN §17): saved and applied at once; returns the new state. Laptop only. */
    setEnabled: (enabled: boolean) => Promise<ShareState>
    getState: () => Promise<ShareState>
    /** Runs the app-start Windows hotspot sync again (turn on, read, save); returns the new state. Laptop only. */
    syncHotspot: () => Promise<ShareState>
    /** Adds the Windows Defender Firewall inbound rule for the share port (elevated UAC prompt) and re-checks; returns the new state. Laptop only. */
    allowFirewall: () => Promise<ShareState>
    /** Pushed when the server starts or stops and when a round's photo link appears or goes. */
    onState: (listener: (state: ShareState) => void) => Unsubscribe
  }
}
