import { useCallback, useEffect, useState } from 'react'
import type { TemplateImportResult, Templates } from '@shared/ipc'

export type TemplatesView = { status: 'loading' } | { status: 'ready'; value: Templates } | { status: 'error' }
export type ImportState = { status: 'idle' } | { status: 'loading' } | { status: 'rejected'; result: Exclude<TemplateImportResult, { ok: true }> }

/**
 * The stored template and the import of a new one (PRD §6.1). A rejected file is reported and
 * leaves any previously loaded valid template intact.
 */
export function useTemplates() {
  const [templates, setTemplates] = useState<TemplatesView>({ status: 'loading' })
  const [importState, setImportState] = useState<ImportState>({ status: 'idle' })

  useEffect(() => {
    let active = true
    window.fotomagica.template
      .getAll()
      .then((value) => active && setTemplates({ status: 'ready', value }))
      .catch(() => active && setTemplates({ status: 'error' }))
    return () => {
      active = false
    }
  }, [])

  /** Resolves `true` when the file became the template. */
  const importFile = useCallback(async (file: File): Promise<boolean> => {
    setImportState({ status: 'loading' })
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const result = await window.fotomagica.template.import({ fileName: file.name || 'template', bytes })
      if (result.ok) {
        setTemplates((current) => (current.status === 'ready' ? { status: 'ready', value: result.template } : current))
        setImportState({ status: 'idle' })
        return true
      }
      setImportState({ status: 'rejected', result })
      return false
    } catch {
      setImportState({ status: 'rejected', result: { ok: false, reason: 'unreadable' } })
      return false
    }
  }, [])

  return { templates, importState, importFile }
}
