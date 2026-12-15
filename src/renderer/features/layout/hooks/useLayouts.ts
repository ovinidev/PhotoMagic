import { useEffect, useState } from 'react'
import type { FixedBoxes } from '@shared/ipc'
import type { Slot } from '@shared/layout'

export type EditorData = { layout: readonly Slot[]; boxes: FixedBoxes }
export type LayoutsView = { status: 'loading' } | { status: 'ready'; value: EditorData } | { status: 'error' }

/** The saved layout (or the PRD seed on first run) and the fixed boxes, read once when the editor opens. */
export function useLayouts(revision?: unknown): LayoutsView {
  const [view, setView] = useState<LayoutsView>({ status: 'loading' })
  useEffect(() => {
    let active = true
    Promise.all([window.fotomagica.layout.get(), window.fotomagica.layout.getBoxes()])
      .then(([layout, boxes]) => active && setView({ status: 'ready', value: { layout, boxes } }))
      .catch(() => active && setView({ status: 'error' }))
    return () => {
      active = false
    }
  }, [revision])
  return view
}
