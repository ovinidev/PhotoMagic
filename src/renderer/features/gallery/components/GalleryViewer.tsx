import { useEffect, useRef, useState } from 'react'
import type { GalleryReprintResult, GalleryShare } from '@shared/ipc'
import { PRINT_COPY } from '@renderer/features/print'
import { QrCode, SHARE_COPY, useShareState } from '@renderer/features/share'
import { cn } from '@renderer/shared/utils/cn'
import { GLASS } from '@renderer/shared/utils/glass'
import { GALLERY_COPY } from '../copy'
import { GalleryImage } from './GalleryImage'
import { montageTime } from '../utils/montageTime'

type Surface = 'tv' | 'laptop'
type Sending = { status: 'idle' } | { status: 'sending' } | { status: 'done'; result: GalleryReprintResult }

function resultText(result: GalleryReprintResult): string {
  if (result.ok) return GALLERY_COPY.sent
  if (result.reason === 'missing') return GALLERY_COPY.missing
  if (result.reason === 'busy') return GALLERY_COPY.busy
  return PRINT_COPY.failures[result.reason]
}

/**
 * One montage fullscreen (PRD §6.6). The three-dot menu offers `Imprimir novamente`, which resends
 * that same file (one copy, no new file). The TV skin is dark glass with 64 px targets; the laptop
 * skin is the light card.
 */
export function GalleryViewer({ fileName, surface, onClose }: { fileName: string; surface: Surface; onClose: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [sending, setSending] = useState<Sending>({ status: 'idle' })
  const [shareState] = useShareState()
  const [share, setShare] = useState<GalleryShare | null>(null)
  const tv = surface === 'tv'
  const isSending = sending.status === 'sending'

  const back = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const opener = document.activeElement
    back.current?.focus()
    return () => {
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return
      event.preventDefault()
      event.stopPropagation()
      if (menuOpen) {
        setMenuOpen(false)
        menu.current?.focus()
      } else onClose()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [menuOpen, onClose])

  const shareStatus = shareState?.status
  const shareRevision = shareState?.revision
  useEffect(() => {
    let active = true
    window.fotomagica.gallery
      .getShare(fileName)
      .then((result) => {
        if (active) setShare(result)
      })
      .catch(() => {
        if (active) setShare({ url: null, wifiQr: null, ssid: '', reason: 'server-error' })
      })
    return () => {
      active = false
    }
  }, [fileName, shareStatus, shareRevision])

  const reprint = () => {
    if (isSending) return
    setMenuOpen(false)
    setSending({ status: 'sending' })
    window.fotomagica.gallery
      .reprint(fileName)
      .then((result) => setSending({ status: 'done', result }))
      .catch(() => setSending({ status: 'done', result: { ok: false, reason: 'failed', detail: '' } }))
  }

  const button = tv
    ? 'flex min-h-16 min-w-16 cursor-pointer items-center justify-center rounded-full px-8 text-3xl font-semibold text-white focus-visible:outline-4 focus-visible:outline-offset-4 focus-visible:outline-white'
    : 'flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[var(--radius-field)] border border-line px-4 text-sm font-medium text-ink hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink'

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={fileName}
      data-testid="gallery-viewer"
      className={cn('fixed inset-0 z-50 flex flex-col', tv ? 'bg-black gap-10 p-12' : 'bg-bg gap-4 p-8')}
    >
      <div className="relative flex items-center justify-between gap-4">
        <button ref={back} type="button" onClick={onClose} className={cn(button, tv && GLASS)}>
          {GALLERY_COPY.back}
        </button>
        <p className={cn('font-semibold tabular-nums', tv ? 'text-4xl text-white' : 'text-ink')}>{montageTime(fileName)}</p>
        <div className="relative">
          <button
            type="button"
            ref={menu}
            aria-label={GALLERY_COPY.menu}
            aria-haspopup="menu"
            aria-expanded={menuOpen && !isSending}
            disabled={isSending}
            onClick={() => setMenuOpen((open) => !open)}
            className={cn(button, tv && GLASS, 'disabled:cursor-not-allowed disabled:opacity-50')}
          >
            <span aria-hidden>⋯</span>
          </button>
          {menuOpen && !isSending ? (
            <div role="menu" className={cn('absolute right-0 z-10 mt-3 flex flex-col overflow-hidden', tv ? cn('rounded-[32px] p-3', GLASS) : 'rounded-[var(--radius-card)] border border-line bg-bg-raised p-1 shadow-lg')}>
              <button
                type="button"
                role="menuitem"
                disabled={isSending}
                onClick={reprint}
                className={cn(
                  'cursor-pointer text-left whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50',
                  tv ? 'min-h-16 px-8 text-3xl font-semibold text-white' : 'min-h-11 rounded-[var(--radius-field)] px-4 text-sm text-ink hover:bg-bg',
                )}
              >
                {GALLERY_COPY.again}
              </button>
            </div>
          ) : null}
        </div>
      </div>
      <div className={cn('flex min-h-0 flex-1 items-center justify-center', tv ? 'flex-col gap-8' : 'flex-col gap-6 md:flex-row')}>
        <div className="flex min-h-0 min-w-0 flex-1 items-center justify-center w-full h-full">
          <GalleryImage fileName={fileName} size="full" dark={tv} className="h-full w-full" />
        </div>
        <section
          aria-label={SHARE_COPY.panelTitle}
          data-testid="gallery-viewer-qr"
          className={cn(
            'flex shrink-0 flex-col items-center justify-center',
            tv ? 'gap-4' : 'w-full max-w-xs gap-4 rounded-[var(--radius-card)] border border-line bg-bg-raised p-5 md:w-64',
          )}
        >
          {share === null ? (
            <p className={cn('text-center', tv ? 'text-2xl text-white/70' : 'text-sm text-ink-muted')}>{GALLERY_COPY.qrLoading}</p>
          ) : share.url ? (
            <>
              <h2 className={cn('font-semibold text-center', tv ? 'text-3xl text-white' : 'text-base text-ink')}>{SHARE_COPY.panelTitle}</h2>
              <div className={cn('flex items-start justify-center', tv ? 'gap-10' : 'flex-col items-center gap-4')}>
                {share.wifiQr ? (
                  <div className="flex flex-col items-center gap-2">
                    <p className={cn('font-semibold text-center', tv ? 'text-2xl text-white' : 'text-xs text-ink')}>{SHARE_COPY.stepWifi}</p>
                    <QrCode text={share.wifiQr} label={SHARE_COPY.wifiAlt(share.ssid)} testId="gallery-qr-wifi" className={tv ? 'size-48' : 'size-32'} />
                    {share.ssid ? <p className={cn('max-w-52 text-center break-words', tv ? 'text-xl text-white/80' : 'text-xs text-ink-muted')}>{share.ssid}</p> : null}
                  </div>
                ) : null}
                <div className="flex flex-col items-center gap-2">
                  <p className={cn('font-semibold text-center', tv ? 'text-2xl text-white' : 'text-xs text-ink')}>
                    {SHARE_COPY.stepScan(share.wifiQr ? 2 : 1)}
                  </p>
                  <QrCode text={share.url} label={SHARE_COPY.linkAlt} testId="gallery-qr-link" className={tv ? 'size-48' : 'size-40'} />
                  <p className={cn('max-w-52 text-center', tv ? 'text-xl text-white/80' : 'text-xs text-ink-muted')}>{SHARE_COPY.noInternet}</p>
                </div>
              </div>
            </>
          ) : (
            <p
              data-testid="gallery-qr-fallback"
              className={cn(
                'text-center',
                tv ? cn('rounded-[24px] px-8 py-5 text-2xl text-white/80', GLASS) : 'text-sm text-ink-muted',
              )}
            >
              {share.reason === 'ok' ? GALLERY_COPY.qrUnavailable['server-error'] : GALLERY_COPY.qrUnavailable[share.reason]}
            </p>
          )}
        </section>
      </div>
      <p role="status" aria-live="polite" data-testid="gallery-reprint-status" className={cn('min-h-8 text-center', tv ? 'text-3xl text-white' : 'text-sm text-ink')}>
        {sending.status === 'sending' ? GALLERY_COPY.sending : sending.status === 'done' ? resultText(sending.result) : ''}
      </p>
    </div>
  )
}
