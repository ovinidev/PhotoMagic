import { useState } from 'react'
import logoUrl from '@brand/logo.png'
import { AttractSettingsRow } from '@renderer/features/attract'
import { CreateEventForm } from '@renderer/features/events'
import { LayoutEditor } from '@renderer/features/layout'
import { PrinterSettingsCard } from '@renderer/features/print'
import { ShareSettingsCard } from '@renderer/features/share'

/**
 * Home screen: only creates an event, never lists old ones (PRD §4.5). Not a feature: it composes
 * `events` and `layout`. The slot editor opens over the form, which keeps what was typed. With an
 * event open (`eventOpen`) the form is locked, so the editor is not reachable during the party (PRD §6.3).
 */
export function HomePage({ eventOpen = false }: { eventOpen?: boolean }) {
  const [editing, setEditing] = useState(false)
  // Bumped when the editor closes: the create-event preview reads the saved boxes again.
  const [layoutRevision, setLayoutRevision] = useState(0)
  return (
    <div className="m-auto flex w-full min-w-0 max-w-[1280px] flex-col items-center px-4 py-3 lg:px-6 lg:py-5">
      {/* RNF12: the full logo on the create-event screen, beside the title so the form fits the window. */}
      {/* The photo-download row sits in the form's left column so 1280×800 keeps no vertical scroll. */}
      <CreateEventForm eventOpen={eventOpen} onEditLayout={() => setEditing(true)} layoutRevision={layoutRevision} logo={<img src={logoUrl} alt="Foto Mágica" className="h-14 w-auto" draggable={false} />} footer={
          <div className="divide-y divide-line rounded-[var(--radius-field)] border border-line bg-bg/50">
            <PrinterSettingsCard />
            <ShareSettingsCard eventOpen={eventOpen} />
            <AttractSettingsRow />
          </div>
        } />
      {editing ? <LayoutEditor
          onClose={() => {
            setEditing(false)
            setLayoutRevision((revision) => revision + 1)
          }}
        /> : null}
    </div>
  )
}
