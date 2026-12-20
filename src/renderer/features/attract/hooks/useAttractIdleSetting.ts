import { useSyncExternalStore } from 'react'
import { ATTRACT_IDLE_KEY, parseAttractIdle } from '../utils/idleSetting'

const listeners = new Set<() => void>()

/** `storage` fires when the other window saves; `listeners` covers a save in this one. */
function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

const read = () => parseAttractIdle(window.localStorage.getItem(ATTRACT_IDLE_KEY))

function save(idleMs: number | null) {
  window.localStorage.setItem(ATTRACT_IDLE_KEY, String(idleMs))
  listeners.forEach((listener) => listener())
}

/** The saved idle time of the attract screen, live across windows, and its setter. */
export function useAttractIdleSetting(): [number | null, (idleMs: number | null) => void] {
  return [useSyncExternalStore(subscribe, read), save]
}
