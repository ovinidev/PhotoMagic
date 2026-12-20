import { useId } from 'react'
import { ATTRACT_COPY } from '../copy'
import { useAttractIdleSetting } from '../hooks/useAttractIdleSetting'
import { ATTRACT_IDLE_OPTIONS, parseAttractIdle } from '../utils/idleSetting'

const C = ATTRACT_COPY.settings

/** Home screen row: how long the TV camera waits untouched before the attract screen. Saves at once. */
export function AttractSettingsRow() {
  const [idleMs, save] = useAttractIdleSetting()
  const selectId = useId()
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
      <label htmlFor={selectId} className="eyebrow">
        {C.title}
      </label>
      <select
        id={selectId}
        className="min-h-11 cursor-pointer rounded-[var(--radius-field)] border border-line bg-bg px-3 text-sm text-ink"
        value={String(idleMs)}
        onChange={(event) => save(parseAttractIdle(event.target.value))}
      >
        {ATTRACT_IDLE_OPTIONS.map((option) => (
          <option key={String(option)} value={String(option)}>
            {option === null ? C.unlimited : C.minutes(option / 60_000)}
          </option>
        ))}
      </select>
    </div>
  )
}
