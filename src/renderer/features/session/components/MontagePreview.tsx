import type { ReactNode } from 'react'
import { useMontagePreview } from '@renderer/shared/hooks/useMontagePreview'
import { SESSION_COPY } from '../copy'

/**
 * The round's montage, filled in as photos come in (PRD §6.3). The same JPEG the TV shows.
 * `overlay` sits exactly over the sheet (the framing slots); `footer` goes under it.
 */
export function MontagePreview({ revision, overlay, footer }: { revision: number; overlay?: ReactNode; footer?: ReactNode }) {
  const preview = useMontagePreview(revision)
  return (
    <figure className="panel flex flex-col gap-4 p-5">
      <figcaption className="eyebrow">{SESSION_COPY.montage}</figcaption>
      <div className="relative mx-auto flex aspect-[1844/1240] w-full max-w-[calc(42vh*1844/1240)] items-center justify-center overflow-hidden rounded-[var(--radius-field)] border border-line bg-bg">
        {preview.status === 'ready' && preview.url ? (
          <img src={preview.url} alt={SESSION_COPY.montageAlt} data-testid="montage-preview" className="h-full w-full object-contain" draggable={false} />
        ) : (
          <p role="status" className={preview.status === 'error' ? 'text-sm text-danger' : 'text-sm text-ink-soft'}>
            {preview.status === 'error' ? SESSION_COPY.montageError : SESSION_COPY.montageLoading}
          </p>
        )}
        {overlay}
      </div>
      {footer}
    </figure>
  )
}
