import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@renderer/shared/components/ui/button'
import { SESSION_COPY } from '../copy'

/** `Encerrar evento` (RF16): confirms before closing the TV and discarding the unprinted round. */
export function EndEventButton() {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!confirmOpen) return
    cancelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) setConfirmOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmOpen, pending])

  const end = async () => {
    setPending(true)
    setFailed(false)
    try {
      await window.fotomagica.event.end()
      setConfirmOpen(false)
    } catch {
      setFailed(true)
      setConfirmOpen(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="flex items-center gap-3">
      {failed ? (
        <p role="alert" className="text-sm text-danger">
          {SESSION_COPY.endError}
        </p>
      ) : null}
      <Button variant="ghost" disabled={pending} onClick={() => setConfirmOpen(true)}>
        {pending ? SESSION_COPY.ending : SESSION_COPY.end}
      </Button>
      {confirmOpen
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
              onClick={(event) => {
                if (event.target === event.currentTarget && !pending) setConfirmOpen(false)
              }}
            >
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                data-testid="end-event-confirm"
                className="w-full max-w-md rounded-[var(--radius-card)] border border-line bg-bg-raised px-8 py-6 text-ink"
              >
                <h2 id={titleId} className="font-display text-2xl">
                  {SESSION_COPY.endConfirmTitle}
                </h2>
                <p className="mt-2 text-sm text-ink-soft">{SESSION_COPY.endConfirmBody}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <Button ref={cancelRef} disabled={pending} onClick={() => setConfirmOpen(false)}>
                    {SESSION_COPY.endCancel}
                  </Button>
                  <Button variant="ghost" disabled={pending} onClick={() => void end()}>
                    {pending ? SESSION_COPY.ending : SESSION_COPY.endConfirm}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
