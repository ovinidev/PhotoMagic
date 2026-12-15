import { useCallback, useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PrinterReport } from '@shared/printerSettings'
import { Button } from '@renderer/shared/components/ui/button'
import { PRINTER_SETTINGS_COPY as C, PRINT_COPY } from '../copy'
import { usePrinterStatus } from '../hooks/usePrinterStatus'

type Read = { status: 'idle' } | { status: 'reading' } | { status: 'done'; report: PrinterReport } | { status: 'error' }

function formatCutValue(value: string | null | undefined): string {
  if (!value) return '—'
  const lower = value.trim().toLowerCase()
  if (lower === 'disable' || lower === 'disabled' || lower === 'off') return 'Desativado'
  if (lower === 'enable' || lower === 'enabled' || lower === 'on') return 'Ativado'
  return value
}

/**
 * Laptop card for the DS-RX1 (DESIGN §10, printer screen): one row on the home page (title, state,
 * `Configurar`) that opens a read-only panel showing the Windows queue, its saved Printing
 * Preferences (paper, orientation, 2" cut), and `Abrir pasta de logs`. Cut and paper are configured
 * only in Windows; the app never modifies printer preferences.
 */
export function PrinterSettingsCard() {
  const status = usePrinterStatus()
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<Read>({ status: 'idle' })
  const [logsState, setLogsState] = useState<'idle' | 'opening' | 'opened' | 'error'>('idle')
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const inspect = useCallback(() => {
    setRead({ status: 'reading' })
    window.fotomagica.printer
      .inspect()
      .then((report) => setRead({ status: 'done', report }))
      .catch(() => setRead({ status: 'error' }))
  }, [])

  const openLogs = useCallback(() => {
    setLogsState('opening')
    window.fotomagica.printer
      .openLogs()
      .then((result) => setLogsState(result.ok ? 'opened' : 'error'))
      .catch(() => setLogsState('error'))
  }, [])

  const disconnected =
    status?.kind === 'offline' ||
    status?.kind === 'not-found' ||
    (read.status === 'done' && !read.report.queue)

  const line = (
    <p role="status" data-testid="printer-settings-status" className="min-w-0 text-sm text-ink-soft">
      {status ? PRINT_COPY.status[status.kind] : PRINT_COPY.status.checking}
    </p>
  )

  return (
    <section aria-labelledby="printer-settings-title" data-testid="printer-settings" className="flex min-w-0 items-center justify-between gap-3 border-t border-line pt-4">
      <div className="min-w-0">
        <h2 id="printer-settings-title" className="eyebrow">
          {C.title}
        </h2>
        {open ? null : line}
      </div>
      <Button
        variant="ghost"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true)
          inspect()
        }}
      >
        {C.open}
      </Button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
              <div role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="printer-settings-panel" className="max-h-full w-full max-w-3xl overflow-y-auto rounded-[var(--radius-card)] border border-line bg-bg-raised px-8 py-6 text-ink">
                <h2 id={titleId} className="font-display text-3xl">
                  {C.title}
                </h2>
                <p className="mt-1 text-sm text-ink-soft">{C.description}</p>

                <div className="mt-5 rounded-[var(--radius-field)] border border-line p-4" data-testid="printer-report">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="eyebrow">{C.readTitle}</h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="ghost" data-testid="printer-open-logs" onClick={openLogs} disabled={logsState === 'opening'}>
                        {logsState === 'opening' ? C.openingLogs : C.openLogs}
                      </Button>
                      <Button variant="ghost" onClick={inspect} disabled={read.status === 'reading'}>
                        {read.status === 'reading' ? C.reading : C.read}
                      </Button>
                    </div>
                  </div>
                  {disconnected ? (
                    <div className="mt-3" data-testid="printer-disconnected">
                      <p role="status" className="text-sm font-medium text-danger">
                        {C.disconnected}
                      </p>
                      <p className="mt-1 text-sm text-ink-soft">{C.disconnectedHint}</p>
                    </div>
                  ) : null}
                  {status?.kind === 'not-found' || (read.status === 'done' && !read.report.queue && status?.kind !== 'offline') ? (
                    <p role="alert" data-testid="printer-not-found-help" className="mt-2 text-sm text-danger">
                      {C.notFoundHelp}
                    </p>
                  ) : null}
                  {read.status === 'done' && !disconnected ? (
                    <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                      <dt className="text-ink-soft">{C.queue}</dt>
                      <dd data-testid="printer-report-queue">{read.report.queue ?? C.noQueue}</dd>
                      <dt className="text-ink-soft">{C.paper}</dt>
                      <dd data-testid="printer-report-paper">{read.report.preferences?.paper ?? '—'}</dd>
                      <dt className="text-ink-soft">{C.orientation}</dt>
                      <dd data-testid="printer-report-orientation">{read.report.preferences?.orientation ?? '—'}</dd>
                      <dt className="text-ink-soft">{C.savedCut}</dt>
                      <dd data-testid="printer-report-cut">{formatCutValue(read.report.preferences?.cut)}</dd>
                    </dl>
                  ) : null}
                  {read.status === 'done' && read.report.detail ? <p className="mt-2 text-xs text-ink-soft">{PRINT_COPY.technicalDetail(read.report.detail)}</p> : null}
                  {read.status === 'error' ? <p className="mt-2 text-sm text-danger">{C.readError}</p> : null}
                  {logsState === 'opened' ? (
                    <p role="status" data-testid="printer-logs-notice" className="mt-2 text-xs text-ink-soft">
                      {C.logsOpened}
                    </p>
                  ) : null}
                  {logsState === 'error' ? (
                    <p role="alert" data-testid="printer-logs-notice" className="mt-2 text-xs text-danger">
                      {C.logsError}
                    </p>
                  ) : null}
                  <p className="mt-2 text-xs text-ink-soft">{C.readHint}</p>
                </div>

                <div className="mt-4 flex justify-end">
                  <Button onClick={() => setOpen(false)}>{C.close}</Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  )
}