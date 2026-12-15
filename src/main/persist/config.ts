import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { CameraPreference } from '@shared/capture'
import { cameraPreferenceSchema, guideBoxListSchema, slotListSchema, webcamCapabilitiesSchema, webcamValuesSchema } from '@shared/ipc'
import { TWO_STRIPS_SEED, migrateTwoStrips, type GuideBox, type Slot } from '@shared/layout'
import { NO_WEBCAM_VALUES, type WebcamCapabilities, type WebcamValues } from '@shared/webcam'
import { defaultShareSettings, shareSettingsSchema, type ShareSettings } from '@shared/share'
import { DEFAULT_USER_ZOOM, sanitizeUserZoom } from '@shared/zoom'

/**
 * `userData/config.json` (DESIGN §9): the layout, the template and the webcam adjustments. Read with Zod; a missing or
 * invalid file falls back to the PRD seed and no template, and an invalid part does not erase
 * the others. The layout, template and boxes sit under a `two-strips` key on disk, so an existing
 * file keeps loading; anything saved for the removed 1-strip mode is ignored.
 */

const templateRefSchema = z.strictObject({
  /** File name inside `userData/templates/`. */
  file: z.string().regex(/^two-strips\.(png|jpg)$/),
  /** The name the operator imported, shown on the create-event screen. */
  fileName: z.string().min(1).max(260),
})

export type TemplateRef = z.infer<typeof templateRefSchema>

export type Config = {
  layout: readonly Slot[]
  template?: TemplateRef
  /**
   * The operator's fixed boxes for the current template (DESIGN §6): where every photo is clipped.
   * Missing uses the template's detected dark boxes, else the seed. Importing a new template clears
   * them, so each template keeps its own boxes.
   */
  boxes?: GuideBox[]
  /** The operator's webcam values and the controls the camera last advertised (RF15, RNF11). */
  camera: CameraPreference | null
  webcam: { values: WebcamValues; capabilities: WebcamCapabilities | null }
  /** The operator's laptop zoom on this computer (DESIGN §3), times the automatic factor. */
  zoom: number
  /** Offline photo download over the event Wi-Fi (DESIGN §17). */
  share: ShareSettings
}

const noWebcam = (): Config['webcam'] => ({ values: { controls: {} }, capabilities: null })

const configSchema = z.object({
  layouts: z
    .object({ 'two-strips': slotListSchema.catch(() => [...TWO_STRIPS_SEED]) })
    .catch(() => ({ 'two-strips': [...TWO_STRIPS_SEED] })),
  templates: z
    .object({ 'two-strips': templateRefSchema.optional().catch(undefined) })
    .catch(() => ({})),
  boxes: z
    .object({ 'two-strips': guideBoxListSchema.optional().catch(undefined) })
    .catch(() => ({})),
  camera: cameraPreferenceSchema.nullable().catch(null),
  webcam: z
    .object({
      values: webcamValuesSchema.catch(() => ({ ...NO_WEBCAM_VALUES, controls: {} })),
      capabilities: webcamCapabilitiesSchema.nullable().catch(null),
    })
    .catch(noWebcam),
  zoom: z.number().optional().catch(undefined),
  share: shareSettingsSchema.catch(defaultShareSettings),
})

export const CONFIG_FILE = 'config.json'
export const TEMPLATES_DIR = 'templates'

export function defaultConfig(): Config {
  return { layout: [...TWO_STRIPS_SEED], camera: null, webcam: noWebcam(), zoom: DEFAULT_USER_ZOOM, share: defaultShareSettings() }
}

/** Parses whatever is on disk; never throws. */
export function parseConfig(raw: unknown): Config {
  const parsed = configSchema.safeParse(raw ?? {})
  if (!parsed.success) return defaultConfig()
  const template = parsed.data.templates['two-strips']
  const saved = parsed.data.boxes['two-strips']
  return {
    layout: migrateTwoStrips(parsed.data.layouts['two-strips']),
    ...(template && { template }),
    ...(saved?.length === TWO_STRIPS_SEED.length && { boxes: saved }),
    camera: parsed.data.camera,
    webcam: parsed.data.webcam as Config['webcam'],
    zoom: sanitizeUserZoom(parsed.data.zoom),
    share: parsed.data.share,
  }
}

export async function readConfig(userData: string): Promise<Config> {
  await queue
  return readFromDisk(userData)
}

async function readFromDisk(userData: string): Promise<Config> {
  try {
    return parseConfig(JSON.parse(await readFile(join(userData, CONFIG_FILE), 'utf8')))
  } catch {
    return defaultConfig()
  }
}

/** Writes through a temporary file and a rename, so a crash mid-write never leaves half a JSON. */
export async function writeConfig(userData: string, config: Config): Promise<void> {
  const path = join(userData, CONFIG_FILE)
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.tmp`
  const { layout, template, boxes, ...rest } = config
  const onDisk = { layouts: { 'two-strips': layout }, templates: { 'two-strips': template }, boxes: { 'two-strips': boxes }, ...rest }
  await writeFile(temporary, JSON.stringify(onDisk, null, 2))
  await rename(temporary, path)
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * Reads, changes and writes `config.json`, one change at a time: a template import and a layout save
 * that land together never undo each other. Returns the config as written.
 */
export function updateConfig(userData: string, change: (config: Config) => Config): Promise<Config> {
  const next = queue.then(async () => {
    const updated = change(await readFromDisk(userData))
    await writeConfig(userData, updated)
    return updated
  })
  queue = next.catch(() => undefined)
  return next
}

/** Writes the preferred camera selection and leaves everything else as it is (DESIGN §5). */
export function saveCamera(userData: string, camera: CameraPreference | null): Promise<Config> {
  return updateConfig(userData, (config) => ({ ...config, camera }))
}

/** Writes the webcam adjustments and leaves the layout and template as they are (RF15). */
export function saveWebcam(userData: string, webcam: Partial<Config['webcam']>): Promise<Config> {
  return updateConfig(userData, (config) => ({ ...config, webcam: { ...config.webcam, ...webcam } }))
}

/** Writes the layout and leaves the template, and everything else, as it is (RF03). */
export function saveLayout(userData: string, slots: readonly Slot[]): Promise<Config> {
  return updateConfig(userData, (config) => ({ ...config, layout: [...slots] }))
}

/** Writes the fixed boxes and leaves everything else as it is (DESIGN §6). */
export function saveBoxes(userData: string, boxes: readonly GuideBox[]): Promise<Config> {
  return updateConfig(userData, (config) => ({ ...config, boxes: [...boxes] }))
}

/** Writes the photo download settings and leaves everything else as it is (DESIGN §17). */
export function saveShare(userData: string, share: ShareSettings): Promise<Config> {
  return updateConfig(userData, (config) => ({ ...config, share }))
}


