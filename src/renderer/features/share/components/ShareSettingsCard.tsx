import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ShareState } from '@shared/ipc'
import { Button } from '@renderer/shared/components/ui/button'
import { cn } from '@renderer/shared/utils/cn'
import { SHARE_COPY } from '../copy'
import { useShareState } from '../hooks/useShareState'

const C = SHARE_COPY.settings

/** Working on the hotspot's Wi-Fi, turned off, or not working (the hotspot sync failed or the server did not start). */
function health(state: ShareState): 'working' | 'off' | 'failed' {
  if (state.hotspotFailed || state.status === 'error') return 'failed'
  return state.status === 'running' ? 'working' : 'off'
}

/**
 * Laptop card for the offline photo download (DESIGN §17), for a non-technical operator: the app
 * follows the Windows Mobile Hotspot by itself, so the card only turns the guest QR on or off, says
 * whether it works on which Wi-Fi, and offers `Tentar de novo` (the same hotspot sync as at app start).
 * On the home screen it is one row (title, status, `Configurar`) so the page fits 1280×800 without
 * scrolling; `Configurar` opens a dialog portalled to `document.body`. The switch saves at once.
 */
export function ShareSettingsCard() {
  const [state, setState] = useShareState()
  const [busy, setBusy] = useState<'saving' | 'retrying' | null>(null)
  // The switch follows the click at once; main's state takes over when the save answers.
  const [wanted, setWanted] = useState<boolean | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const panelTitleId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!state) return <p className="text-sm text-ink-soft">{SHARE_COPY.loading}</p>

  // Main's settings, not a copy here: the hotspot sync may have changed the Wi-Fi since the dialog opened.
  const setEnabled = (enabled: boolean) => {
    setBusy('saving')
    setWanted(enabled)
    setSaveFailed(false)
    window.fotomagica.share
      .getSettings()
      .then((settings) => window.fotomagica.share.saveSettings({ ...settings, enabled }))
      .then(setState)
      .catch(() => setSaveFailed(true))
      .finally(() => {
        setBusy(null)
        setWanted(null)
      })
  }

  const retry = () => {
    setBusy('retrying')
    setSaveFailed(false)
    window.fotomagica.share
      .syncHotspot()
      .then(setState)
      .catch(() => setState({ ...state, hotspotFailed: true }))
      .finally(() => setBusy(null))
  }

  const now = health(state)
  const status = (short: boolean) => (
    <p role="status" data-testid="share-status" className={cn('min-w-0 text-sm', now === 'failed' || saveFailed ? 'text-danger' : 'text-ink-soft')}>
      {busy === 'retrying' ? C.retrying : saveFailed ? C.saveFailed : now === 'working' ? C.working(state.ssid) : now === 'off' ? C.off : short ? C.failedShort : C.failed}
    </p>
  )
  return (
    <section aria-labelledby="share-settings-title" data-testid="share-settings" className="flex min-w-0 items-center justify-between gap-3 border-t border-line pt-4">
      <div className="min-w-0">
        <h2 id="share-settings-title" className="eyebrow">
          {C.title}
        </h2>
        {open ? null : status(true)}
      </div>
      <Button variant="ghost" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {C.open}
      </Button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
              <div role="dialog" aria-modal="true" aria-labelledby={panelTitleId} data-testid="share-settings-panel" className="max-h-full w-full max-w-xl overflow-y-auto rounded-[var(--radius-card)] border border-line bg-bg-raised px-8 py-6 text-ink">
                <h2 id={panelTitleId} className="font-display text-3xl">
                  {C.title}
                </h2>
                <p className="mt-1 text-sm text-ink-soft">{C.description}</p>
                <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                  <input type="checkbox" className="size-5 cursor-pointer accent-ink" disabled={busy !== null} checked={wanted ?? state.status !== 'off'} onChange={(event) => setEnabled(event.target.checked)} />
                  {C.enabled}
                </label>
                <div className="mt-4">{status(false)}</div>
                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <Button variant="ghost" onClick={retry} disabled={busy !== null}>
                    {C.retry}
                  </Button>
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
