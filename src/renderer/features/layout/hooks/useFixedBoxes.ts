import { useLayouts } from './useLayouts'

/**
 * The fixed boxes in use (DESIGN §6), for the create-event preview. Read again whenever
 * `revision` changes: the home page bumps it when the editor closes, and a new template counts too.
 * `null` until read, or when the read fails (the preview then shows the standard boxes).
 */
export function useFixedBoxes(revision: unknown) {
  const view = useLayouts(revision)
  if (view.status !== 'ready') return null
  const { layout, boxes } = view.value
  return boxes.boxes.filter((box) => !layout.some((slot) => slot.id === box.id && slot.hidden))
}
