import { useSessionAction } from '@renderer/shared/hooks/useSessionAction'
import type { ComponentProps, ReactNode } from 'react'
import markUrl from '@brand/mark.png'
import { COPIES } from '@shared/constants'
import type { EventSession } from '@shared/ipc'
import { ShareQrPanel, useShareState } from '@renderer/features/share'
import { useMontagePreview } from '@renderer/shared/hooks/useMontagePreview'
import { cn } from '@renderer/shared/utils/cn'
import { BAR } from '@renderer/shared/utils/glass'
import { PRINT_COPY, copiesLabel } from '../copy'
import { usePrinterStatus } from '../hooks/usePrinterStatus'
import { printProgress } from '../utils/printProgress'
import { PrintJob } from './PrintJob'
import { TvIcon } from './TvIcon'

function TvAction({ label, icon, onClick, disabled, primary }: { label: string; icon: ComponentProps<typeof TvIcon>['name']; onClick: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-16 min-w-16 cursor-pointer flex-col items-center gap-3 text-2xl font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white"
    >
      <span aria-hidden className={cn('flex size-28 items-center justify-center rounded-full', primary ? 'bg-white text-ink' : 'bg-white/20 text-white ring-2 ring-white/30 ring-inset')}>
        <TvIcon name={icon} />
      </span>
      {label}
    </button>
  )
}

/**
 * The TV print screen (PRD §6.5, DESIGN §14, figure 9). The operator runs the TV; the guests watch
 * from a distance. Over the darkened camera: a printer warning on top when there is one, the sheet
 * preview (or the print status, `PrintJob`, driven only by the steps main reports) and the
 * download QR codes. Every action sits in one bottom bar that never moves between phases, where the
 * shutter was: `Menos`, the copies and `Mais`, then the main action and the secondary one. Before a
 * print `Imprimir` leads; after it `Nova rodada` leads and `Imprimir novamente` is secondary; a
 * failure keeps the round and leads with `Tentar novamente`. Every action is an invoke; main owns the
 * round. `framing` (from the TV shell) lays the per-photo framing over the sheet preview and its
 * buttons under it, while the round can still be framed.
 */
export function PrintScreen({ session, framing }: { session: EventSession; framing?: { overlay: ReactNode; controls: ReactNode } }) {
  const preview = useMontagePreview(session.previewRevision)
  const printer = usePrinterStatus()
  const [share] = useShareState()
  const { phase, copies } = session
  const { run, pending, error } = useSessionAction()
  const api = window.fotomagica.session
  const busy = pending || phase.kind === 'printing'
  const adjustCopies = (delta: 1 | -1) => run(() => api.adjustCopies(delta))
  const progress = printProgress(phase)
  const printerProblem = Boolean(printer && printer.kind !== 'ready')
  const printerWarning =
    printerProblem && printer && (phase.kind === 'review' || phase.kind === 'printed')
      ? `${PRINT_COPY.status[printer.kind]}.`
      : null

  return (
    <div data-testid="print-screen" data-phase={phase.kind} className="absolute inset-0 flex flex-col bg-black/65">
      {/* The symbol only, outside the sheet preview, at most 48 px (DESIGN §14). */}
      <img src={markUrl} alt="" aria-hidden data-testid="print-mark" className="absolute top-12 right-12 size-12 invert" draggable={false} />

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8 px-16 pt-28 pb-6">
        <div role="status" aria-live="polite" className="w-full empty:hidden">
        {error ? <p role="alert" className="rounded-2xl bg-warning p-6 text-center text-4xl text-ink">Falha no comando. Tente novamente.</p> : null}
          {phase.kind === 'print-failed' ? (
            <div data-testid="tv-print-alert" className="rounded-[32px] bg-warning px-10 py-8 text-center text-ink">
              <p className="flex items-center justify-center gap-4 text-5xl font-semibold">
                <span aria-hidden>⚠</span>
                <span>{PRINT_COPY.failures[phase.reason]}</span>
              </p>
              {phase.fileName ? <p className="mt-4 text-3xl">{PRINT_COPY.savedKept}</p> : null}
            </div>
          ) : printerWarning ? (
            <p data-testid="tv-printer-status" className="rounded-[32px] bg-warning px-10 py-6 text-center text-4xl font-semibold text-ink">
              {printerWarning}
            </p>
          ) : null}
        </div>

        {/* The sheet stays narrower than the screen so preview, status and QR codes fit above the action bar. */}
        <div className="flex w-[78%] justify-center">
        {progress.kind === 'job' ? (
          <PrintJob progress={progress} />
        ) : (
          <div className="relative flex aspect-[1844/1240] w-full items-center justify-center overflow-hidden rounded-[24px] bg-white/10 ring-2 ring-white/15">
            {preview.status === 'ready' && preview.url ? (
              <img src={preview.url} alt={PRINT_COPY.previewAlt} data-testid="print-preview" className="h-full w-full object-contain" draggable={false} />
            ) : (
              <p className="text-3xl text-white/80">{preview.status === 'error' ? PRINT_COPY.previewError : PRINT_COPY.previewLoading}</p>
            )}
            {preview.status === 'ready' && preview.url ? framing?.overlay : null}
          </div>
        )}
        </div>

        {progress.kind === 'job' ? null : framing?.controls}

        {/* Offline photo download (DESIGN §17): shown once the montage is saved and the local server is up. */}
        <ShareQrPanel state={share} />
      </div>

      <div data-testid="print-actions" className={cn('flex flex-col items-center gap-6 px-12 pt-8 pb-12', BAR)}>
        <div className="flex items-center gap-12">
          <TvAction label={PRINT_COPY.less} icon="less" disabled={busy || copies <= COPIES.min} onClick={() => adjustCopies(-1)} />
          <p data-testid="copies" className="min-w-72 text-center text-5xl font-semibold whitespace-nowrap text-white tabular-nums">
            {copiesLabel(copies)}
          </p>
          <TvAction label={PRINT_COPY.more} icon="more" disabled={busy || copies >= COPIES.max} onClick={() => adjustCopies(1)} />
        </div>
        <div className="flex items-start justify-center gap-24">
          {phase.kind === 'printed' ? (
            <>
              <TvAction label={PRINT_COPY.newRound} disabled={busy} icon="newRound" primary onClick={() => run(api.newRound, true)} />
              <TvAction label={PRINT_COPY.again} disabled={busy} icon="print" onClick={() => run(api.reprint, true)} />
            </>
          ) : (
            <>
              <TvAction label={phase.kind === 'print-failed' ? PRINT_COPY.retry : PRINT_COPY.print} icon="print" primary={!printerProblem} disabled={busy} onClick={() => run(api.print, true)} />
              <TvAction label={PRINT_COPY.cancel} icon="cancel" disabled={busy} onClick={() => run(api.cancel, true)} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
