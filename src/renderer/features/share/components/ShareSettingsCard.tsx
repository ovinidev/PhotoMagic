import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ShareState } from '@shared/ipc'
import { Button } from '@renderer/shared/components/ui/button'
import { cn } from '@renderer/shared/utils/cn'
import { SHARE_COPY } from '../copy'
import { useShareState } from '../hooks/useShareState'

const C = SHARE_COPY.settings

/**
 * What the operator reads. `working` only while the server listens (main allows only the hotspot
 * address) and the last hotspot sync worked, so the TV has a valid Wi-Fi QR. Off stays `Desligado`
 * once the operator turned it off; off after a failed sync says what to do. A busy port has its own message.
 */
function health(state: ShareState): 'working' | 'off' | 'failed' | 'port-busy' | 'firewall-blocked' {
  if (state.status === 'running') return state.hotspotFailed ? 'failed' : state.firewallBlocked ? 'firewall-blocked' : 'working'
  if (state.status === 'error') return state.error === 'port-in-use' ? 'port-busy' : 'failed'
  return state.hotspotFailed ? 'failed' : 'off'
}

/**
 * Laptop card for the offline photo download (DESIGN §17), for a non-technical operator: the app
 * follows the Windows Mobile Hotspot by itself, so the card only turns the guest QR on or off, says
 * whether it works on which Wi-Fi, and offers `Tentar de novo` (the same hotspot sync as at app start).
 * On the home screen it is one row (title, status, `Configurar`) so the page fits 1280×800 without
 * scrolling; `Configurar` opens a dialog portalled to `document.body`. The switch saves at once,
 * except turning it off during an open event (`eventOpen`), which asks for confirmation first.
 */
export function ShareSettingsCard({ eventOpen = false }: { eventOpen?: boolean }) {
  const [state, setState] = useShareState()
  const [busy, setBusy] = useState<'saving' | 'retrying' | 'firewall' | null>(null)
  // The switch follows the click at once; main's state takes over when the save answers.
  const [wanted, setWanted] = useState<boolean | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [confirmOff, setConfirmOff] = useState(false)
  const panelTitleId = useId()
  const confirmTitleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (confirmOff) {
        setConfirmOff(false)
      } else {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, confirmOff])

  useEffect(() => {
    if (confirmOff) cancelRef.current?.focus()
  }, [confirmOff])

  if (!state) return <p className="text-sm text-ink-soft">{SHARE_COPY.loading}</p>

  // While busy the controls stay enabled (a disabled control would drop the keyboard focus); clicks are ignored.
  const setEnabled = (enabled: boolean) => {
    if (busy) return
    setBusy('saving')
    setWanted(enabled)
    setSaveFailed(false)
    window.fotomagica.share
      .setEnabled(enabled)
      .then(setState)
      .catch(() => setSaveFailed(true))
      .finally(() => {
        setBusy(null)
        setWanted(null)
      })
  }

  const onToggle = (enabled: boolean) => {
    if (busy) return
    if (!enabled && eventOpen) {
      setConfirmOff(true)
      return
    }
    setEnabled(enabled)
  }

  const retry = () => {
    if (busy) return
    setBusy('retrying')
    setSaveFailed(false)
    window.fotomagica.share
      .syncHotspot()
      .then(setState)
      .catch(() => setState({ ...state, hotspotFailed: true }))
      .finally(() => setBusy(null))
  }

  const allowFirewall = () => {
    if (busy) return
    setBusy('firewall')
    setSaveFailed(false)
    window.fotomagica.share
      .allowFirewall()
      .then(setState)
      .catch(() => setSaveFailed(true))
      .finally(() => setBusy(null))
  }

  const now = health(state)
  const isError = now === 'failed' || now === 'port-busy' || now === 'firewall-blocked' || saveFailed
  const status = (short: boolean) => (
    <p role="status" data-testid="share-status" className={cn('min-w-0 text-sm', isError ? 'text-danger' : 'text-ink-soft')}>
      {busy === 'retrying'
        ? C.retrying
        : busy === 'firewall'
          ? C.allowingFirewall
          : saveFailed
            ? C.saveFailed
            : now === 'working'
              ? C.working(state.ssid)
              : now === 'off'
                ? C.off
                : short
                  ? C.failedShort
                  : now === 'port-busy'
                    ? C.portBusy
                    : now === 'firewall-blocked'
                      ? C.firewallBlocked
                      : C.failed}
    </p>
  )
  return (
    <section aria-labelledby="share-settings-title" data-testid="share-settings" className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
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
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-6" onClick={(event) => event.target === event.currentTarget && setOpen(false)}>
              <div role="dialog" aria-modal="true" aria-labelledby={panelTitleId} data-testid="share-settings-panel" className="max-h-full w-full max-w-xl overflow-y-auto panel px-8 py-7 text-ink">
                <h2 id={panelTitleId} className="font-display text-3xl">
                  {C.title}
                </h2>
                <p className="mt-1 text-sm text-ink-soft">{C.description}</p>
                <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm text-ink">
                  <input type="checkbox" className="size-5 cursor-pointer accent-ink aria-disabled:cursor-wait aria-disabled:opacity-50" aria-disabled={busy !== null} checked={wanted ?? state.status !== 'off'} onChange={(event) => onToggle(event.target.checked)} />
                  {C.enabled}
                </label>
                <div className="mt-4">{status(false)}</div>
                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  {now === 'firewall-blocked' ? (
                    <Button variant="ghost" className="aria-disabled:cursor-wait aria-disabled:opacity-50" onClick={allowFirewall} aria-disabled={busy !== null}>
                      {C.allowFirewall}
                    </Button>
                  ) : null}
                  {now !== 'off' ? (
                    <Button variant="ghost" className="aria-disabled:cursor-wait aria-disabled:opacity-50" onClick={retry} aria-disabled={busy !== null}>
                      {C.retry}
                    </Button>
                  ) : null}
                  <Button onClick={() => setOpen(false)}>{C.close}</Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      {open && confirmOff
        ? createPortal(
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-6" onClick={(event) => event.target === event.currentTarget && setConfirmOff(false)}>
              <div role="alertdialog" aria-modal="true" aria-labelledby={confirmTitleId} data-testid="share-disable-confirm" className="w-full max-w-md panel px-8 py-7 text-ink">
                <h2 id={confirmTitleId} className="font-display text-2xl">
                  {C.disableConfirmTitle}
                </h2>
                <p className="mt-2 text-sm text-ink-soft">{C.disableConfirmBody}</p>
                <div className="mt-6 flex flex-wrap justify-end gap-3">
                  <Button ref={cancelRef} onClick={() => setConfirmOff(false)}>
                    {C.disableCancel}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setConfirmOff(false)
                      setEnabled(false)
                    }}
                  >
                    {C.disableConfirm}
                  </Button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  )
}
