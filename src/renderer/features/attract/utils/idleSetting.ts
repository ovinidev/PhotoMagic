import { ATTRACT_IDLE_MS } from './slides'

/** The idle times the operator can pick, in ms; `null` is `Ilimitado`: the attract screen never shows. */
export const ATTRACT_IDLE_OPTIONS = [ATTRACT_IDLE_MS, 15 * 60_000, 25 * 60_000, null] as const

/** localStorage key, shared by the laptop and TV windows (same origin). */
export const ATTRACT_IDLE_KEY = 'attractIdleMs'

/** Reads a stored or selected value; anything unknown falls back to the default. */
export function parseAttractIdle(value: string | null): number | null {
  const match = ATTRACT_IDLE_OPTIONS.find((option) => String(option) === value)
  return match === undefined ? ATTRACT_IDLE_MS : match
}
