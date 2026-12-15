import markUrl from '@brand/mark.png'
import type { EventSession, Timer } from '@shared/ipc'
import { roundSize } from '@shared/layout'
import { TIMER_OPTIONS } from '@shared/round'
import { TvGallery } from '@renderer/features/gallery'
import { cn } from '@renderer/shared/utils/cn'
import { CAPTURE_COPY } from '../copy'
import type { ShutterState } from '../hooks/useShutter'
import { BAR, GLASS } from '@renderer/shared/utils/glass'

/**
 * TV capture chrome over the live image (DESIGN §14), in the iPhone camera look: the countdown right
 * under the webcam, so the guests posing at a distance look at the lens and not down at the number, and a dark translucent bottom bar with the `1/3` counter pill above a 240 px white shutter
 * in a ring, the gallery thumbnail to its left and the timer (off, 5 s, 10 s) to its right. The
 * shutter shrinks and dims while pressed. The brand symbol in the top-right corner takes the photo too.
 * Every target is at least 64 px.
 */
export function CaptureControls({
  session,
  shutter,
  disabled,
  warning,
  cornerDisabled = false,
  onGalleryOpenChange,
}: {
  session: EventSession
  shutter: ShutterState
  disabled: boolean
  warning?: string | null
  cornerDisabled?: boolean
  onGalleryOpenChange?: ((open: boolean) => void) | undefined
}) {
  const total = roundSize(session.slots)
  const current = Math.min(session.taken + 1, total)
  const setTimer = (timer: Timer) => void window.fotomagica.session.setTimer(timer).catch(() => {})
  const discardLastPhoto = () => void window.fotomagica.session.discardLastPhoto().catch(() => {})

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-40 flex flex-col items-center gap-4">
        {warning ? (
          <div role="status" aria-live="polite" className="mx-12 mt-4">
            <p data-testid="tv-capture-printer-status" className="rounded-[28px] bg-warning/95 px-8 py-4 text-center text-3xl font-semibold text-ink shadow-lg">
              {warning}
            </p>
          </div>
        ) : null}
        {shutter.countdown !== null ? (
          <>
            <span data-testid="countdown" aria-live="assertive" className="text-[300px] leading-none font-semibold text-white tabular-nums drop-shadow-[0_4px_24px_rgba(0,0,0,0.5)]">
              {shutter.countdown}
            </span>
            <span className="rounded-full bg-black/40 px-8 py-3 text-4xl font-semibold text-white">{CAPTURE_COPY.lookUp}</span>
          </>
        ) : null}
      </div>
      {shutter.flashing ? <div aria-hidden className="pointer-events-none absolute inset-0 bg-white motion-reduce:hidden" /> : null}
      {shutter.failed ? (
        <p role="alert" className={cn('absolute inset-x-16 top-48 rounded-[32px] px-10 py-6 text-center text-3xl text-white', GLASS)}>
          {CAPTURE_COPY.captureError}
        </p>
      ) : null}

      {/*
        Hidden button immediately to the left of the corner logo: discards the last captured photo
        so the operator can step back one shot without leaving the camera screen.
      */}
      <button
        type="button"
        data-testid="hidden-retake"
        aria-label={CAPTURE_COPY.discardLastPhoto}
        disabled={disabled || cornerDisabled || shutter.busy || session.taken === 0}
        onClick={discardLastPhoto}
        className="absolute top-0 right-40 z-10 size-40 cursor-pointer bg-transparent focus-visible:outline-4 focus-visible:-outline-offset-8 focus-visible:outline-white"
      />

      {/*
        The brand symbol in the top-right corner, where the print screen shows it too, is a second
        shutter. The tap area is the corner square as tall as the top bar, larger than the 48 px symbol.
      */}
      <button
        type="button"
        data-testid="corner-shutter"
        aria-label={CAPTURE_COPY.cornerShutter}
        disabled={disabled || cornerDisabled || shutter.busy}
        onClick={shutter.trigger}
        className="absolute top-0 right-0 z-10 size-40 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-4 focus-visible:-outline-offset-8 focus-visible:outline-white"
      >
        <img src={markUrl} alt="" aria-hidden data-testid="capture-mark" className="absolute top-12 right-12 size-12 invert" draggable={false} />
      </button>

      <div data-testid="tv-bottom-bar" className={cn('absolute inset-x-0 bottom-0 flex flex-col items-center gap-8 pt-8 pb-16', BAR)}>
        <p data-testid="photo-counter" className="rounded-full bg-black/40 px-8 py-2 text-5xl font-semibold text-white tabular-nums">
          {CAPTURE_COPY.counter(current, total)}
        </p>
        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center px-12">
          <div className="flex justify-start">
            <TvGallery disabled={shutter.busy} onOpenChange={onGalleryOpenChange} />
          </div>
          <button
            type="button"
            aria-label={CAPTURE_COPY.shutter}
            disabled={disabled || shutter.busy}
            onClick={shutter.trigger}
            className="group flex size-60 cursor-pointer items-center justify-center rounded-full border-[10px] border-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-4 focus-visible:outline-offset-8 focus-visible:outline-white"
          >
            <span className="size-48 rounded-full bg-shutter shadow-[0_4px_24px_rgba(0,0,0,0.35)] group-active:scale-[0.86] group-active:bg-white/75 group-disabled:scale-100" />
          </button>
          <div role="radiogroup" aria-label={CAPTURE_COPY.timer} className="flex justify-self-end gap-1 rounded-full bg-black/40 p-2">
            {TIMER_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={session.timer === option}
                aria-label={CAPTURE_COPY.timerOptions[option]}
                disabled={shutter.busy}
                onClick={() => setTimer(option)}
                className={cn(
                  'min-h-16 min-w-16 cursor-pointer rounded-full px-4 text-3xl font-semibold tabular-nums disabled:cursor-not-allowed',
                  session.timer === option ? 'bg-white/20 text-timer' : 'text-white',
                )}
              >
                {CAPTURE_COPY.timerShort[option]}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
