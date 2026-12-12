import { EVENT_NAME_MAX_LENGTH } from './eventName'
import { isMontageFileName } from './montageName'

/** Parent folder on the Desktop that holds all event folders (keeps Desktop clean). */
export const EVENTS_ROOT_FOLDER = 'Foto mágica'

/**
 * An existing event folder has at least one montage written by this app (`HH-mm-ss.jpg`).
 * Random folders on the Desktop (empty or with unrelated files) are rejected.
 */
export function isEventFolderEntries(entries: readonly string[]): boolean {
  return entries.some(isMontageFileName)
}

/**
 * Extracts a safe display name from an imported event folder path, capped to `EVENT_NAME_MAX_LENGTH`.
 */
export function eventNameFromFolder(folderPath: string): string | null {
  const segment = folderPath.split(/[\\/]/).filter(Boolean).at(-1)?.trim() ?? ''
  if (segment.length === 0) return null
  return segment.slice(0, EVENT_NAME_MAX_LENGTH)
}
