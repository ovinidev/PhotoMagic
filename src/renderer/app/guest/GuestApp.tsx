import { SessionError } from '@renderer/shared/components/SessionError'
import { useState } from 'react'
import { AttractScreen } from '@renderer/features/attract'
import { CameraView, CloseHoldLayer } from '@renderer/features/camera'
import { PrintScreen } from '@renderer/features/print'
import { useFramingEditor } from '@renderer/features/session'
import type { EventSession } from '@shared/ipc'
import { useSessionState } from '@renderer/shared/hooks/useSessionState'
import { guestScreen } from './screens'

/** The print screen with the per-photo framing on its preview, like the laptop's (RF09). */
function TvPrintScreen({ session }: { session: EventSession }) {
  const framing = useFramingEditor(session, 'tv')
  return <PrintScreen session={session} framing={framing} />
}

/**
 * TV window shell, 1080×1920 logical portrait. Main only creates this window when the event starts,
 * so the camera opens right away (DESIGN §14: dark glass over the image; only the small corner mark, which takes the photo). After the
 * third photo the print screen sits over the darkened camera, which stays open for the next round.
 * Screen changes are instant. A fresh round left untouched brings up the attract screen over the
 * camera; a tap hides it and the round goes on (DESIGN §14, Attract screen). Two fingers held for
 * 2 s hide this window; the laptop reopens it (DESIGN §3).
 */
export function GuestApp() {
  const [view, retry] = useSessionState()
  const [overlayOpen, setOverlayOpen] = useState(false)
  const session = view.status === 'ready' && view.value.kind === 'event' ? view.value : null
  if (view.status === 'error') return <SessionError retry={retry} tv />
  if (view.status === 'loading') return <main className="flex h-full items-center justify-center bg-black text-4xl text-white" role="status">Carregando…</main>
  const screen = guestScreen(session)

  return (
    <main className="relative h-full w-full overflow-hidden bg-black">
      <CameraView session={session} onOverlayChange={setOverlayOpen} />
      {screen === 'print' && session ? (
        <div data-testid="guest-screen" className="absolute inset-0">
          <TvPrintScreen session={session} />
        </div>
      ) : null}
      <AttractScreen active={screen === 'camera' && session !== null && session.taken === 0 && !overlayOpen} />
      <CloseHoldLayer />
    </main>
  )
}
