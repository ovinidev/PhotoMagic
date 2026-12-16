import { StatusDot } from '@renderer/shared/components/ui/status-dot'
import { cn } from '@renderer/shared/utils/cn'
import { PRINT_COPY } from '../copy'
import { usePrinterStatus } from '../hooks/usePrinterStatus'

/**
 * Laptop: one line with the printer state (PRD §6.3, DESIGN §10). Green only when the spooler
 * reports no error; anything else is red, including "the driver did not report".
 */
export function PrinterStatusLine() {
  const status = usePrinterStatus()
  const tone = status === null ? 'neutral' : status.kind === 'ready' ? 'ok' : 'danger'
  const title = PRINT_COPY.status[status?.kind ?? 'checking']
  const detail = status && 'detail' in status ? status.detail : null
  return (
    <div role="status" aria-live="polite" data-testid="printer-status" data-kind={status?.kind ?? 'checking'} className="flex items-start gap-3">
      <StatusDot tone={tone} />
      <div>
        <p className={cn('font-medium', tone === 'danger' ? 'text-danger' : 'text-ink')}>{title}</p>
        {status?.kind === 'not-found' ? (
          <p data-testid="printer-not-found-hint" className="text-sm text-ink-soft">
            {PRINT_COPY.notFoundHint}
          </p>
        ) : null}
        {detail ? <p className="text-sm text-ink-soft">{PRINT_COPY.technicalDetail(detail)}</p> : null}
      </div>
    </div>
  )
}
