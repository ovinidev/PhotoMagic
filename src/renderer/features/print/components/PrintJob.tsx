import { cn } from '@renderer/shared/utils/cn'
import { PRINT_COPY } from '../copy'
import type { PrintProgress } from '../utils/printProgress'

type Job = Extract<PrintProgress, { kind: 'job' }>

export function PrintJob({ progress }: { progress: Job }) {
  const percent = Math.round(progress.value * 100)
  return (
    <div data-testid="print-job" data-stage={progress.stage} className="flex w-full flex-col items-center gap-12">
      <div
        role="progressbar"
        aria-label={PRINT_COPY.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        data-testid="print-progress"
        className="h-5 w-[72%] overflow-hidden rounded-full bg-white/20"
      >
        <div className="h-full rounded-full bg-white" style={{ width: `${percent}%` }} />
      </div>

      <p data-testid="print-message" role="status" aria-live="polite" className={cn('text-center font-semibold text-white', progress.stage === 'done' ? 'text-6xl' : 'text-4xl')}>
        {PRINT_COPY.stage[progress.stage]}
      </p>
    </div>
  )
}
