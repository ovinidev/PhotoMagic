import { useId, useState, type ReactNode } from 'react'
import { checkEventName } from '@shared/files'
import type { EventImportError } from '@shared/ipc'
import { TvStatus, useDisplayState } from '@renderer/features/camera'
import { Button } from '@renderer/shared/components/ui/button'
import { cn } from '@renderer/shared/utils/cn'
import { EVENTS_COPY } from '../copy'
import { useTemplates } from '../hooks/useTemplates'
import { TemplatePicker } from './TemplatePicker'

/**
 * Create event (PRD §6.1, RF01, RF02, RF04): name, template
 * and the TV. `Iniciar evento` stays disabled until all of them are valid; main checks them again,
 * opens the TV and creates or reuses `Desktop\<name>`.
 *
 * `onEditLayout` opens the slot editor (PRD §5, "Slot editor, optional"): right after a template is
 * accepted, and from the button below the template. The home page owns the editor. `footer` is a
 * slot under `Iniciar evento` (the home page puts the photo-download row there, DESIGN §17).
 * `eventOpen`: the operator came home during an event, so everything that would create another event
 * or change the template and layout is disabled, with the reason (PRD §4.5).
 */
export function CreateEventForm({
  onEditLayout,
  logo,
  footer,
  layoutRevision,
  eventOpen = false,
}: { onEditLayout?: () => void; logo?: ReactNode; footer?: ReactNode; layoutRevision?: number; eventOpen?: boolean } = {}) {
  const nameId = useId()
  const nameHintId = useId()
  const [name, setName] = useState('')
  const [pending, setPending] = useState<'start' | 'import' | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [display] = useDisplayState()
  const { templates, importState, importFile } = useTemplates()

  const nameCheck = checkEventName(name)
  const showNameError = !nameCheck.ok && name.length > 0
  const template = templates.status === 'ready' ? templates.value : null
  const guest = display.status === 'ready' ? display.value.guest.kind : null
  // The booth TV always stands upright: only a portrait TV opens the camera (RF04).
  const tvReady = guest === 'portrait'
  // No template is fine: the sheet is plain white with the standard boxes (PRD §6.1). A rejected file
  // blocks the start only when no valid template is already loaded; otherwise the valid template stays usable.
  const rejectedWithoutTemplate = importState.status === 'rejected' && template === null
  const canImport = !eventOpen && templates.status === 'ready' && importState.status !== 'loading' && !rejectedWithoutTemplate && tvReady && !pending
  const canStart = nameCheck.ok && canImport
  // Why `Importar evento` is disabled, so the operator always sees why it cannot be clicked.
  const importBlocked = eventOpen
    ? 'eventOpen'
    : pending || templates.status !== 'ready' || importState.status === 'loading'
      ? null
      : rejectedWithoutTemplate
        ? 'template'
        : !tvReady
          ? 'tv'
          : null
  // Why `Iniciar evento` is disabled, so the operator never faces a grey button without a reason.
  const blocked = eventOpen
    ? 'eventOpen'
    : pending || templates.status !== 'ready' || importState.status === 'loading'
      ? null
      : !nameCheck.ok
        ? nameCheck.reason === 'empty'
          ? 'name'
          : 'invalidName'
        : importBlocked

  const start = async () => {
    if (!canStart) return
    setPending('start')
    setErrorMessage(null)
    try {
      const result = await window.fotomagica.event.start({ name })
      // On success main pushes `session:state` and the app moves to the event screen.
      if (!result.ok) setErrorMessage(EVENTS_COPY.startErrors[result.reason])
    } catch {
      setErrorMessage(EVENTS_COPY.startFailed)
    } finally {
      setPending(null)
    }
  }

  const importEvent = async () => {
    if (!canImport) return
    setPending('import')
    setErrorMessage(null)
    try {
      const result = await window.fotomagica.event.import()
      if (!result.ok && result.reason !== 'cancelled') {
        const reason: Exclude<EventImportError, 'cancelled'> = result.reason
        setErrorMessage(EVENTS_COPY.importErrors[reason])
      }
    } catch {
      setErrorMessage(EVENTS_COPY.importFailed)
    } finally {
      setPending(null)
    }
  }

  return (
    <section aria-labelledby="create-event-title" data-testid="create-event-card" className="w-full min-w-0 panel px-5 py-4 text-base lg:px-8 lg:py-6">
      <div className="flex items-center gap-6">
        {logo}
        <div>
          <p className="text-sm text-ink-soft">{EVENTS_COPY.studio}</p>
          <h1 id="create-event-title" className="font-display mt-1 text-[36px] leading-none text-ink">
            {EVENTS_COPY.title}
          </h1>
        </div>
      </div>
      <form
        className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6 lg:mt-5 lg:gap-10"
        onSubmit={(event) => {
          event.preventDefault()
          void start()
        }}
      >
        {/* Wide windows: the details on the left, the sheet preview large on the right (DESIGN §14). */}
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
        <div className="flex flex-col gap-2">
          <label htmlFor={nameId} className="eyebrow">
            {EVENTS_COPY.name}
          </label>
          <input
            id={nameId}
            value={name}
            disabled={eventOpen}
            maxLength={200}
            autoComplete="off"
            placeholder={EVENTS_COPY.namePlaceholder}
            aria-invalid={showNameError}
            aria-describedby={nameHintId}
            onChange={(event) => setName(event.target.value)}
            className={cn(
              // Editorial field: a single hairline under serif text, like a printed invitation.
              'font-display min-h-12 border-0 border-b bg-transparent px-0 text-2xl text-ink placeholder:text-ink-soft/50',
              'focus-visible:border-ink focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              showNameError ? 'border-danger' : 'border-ink/25',
            )}
          />
          <p id={nameHintId} className={cn('text-sm', showNameError ? 'text-danger' : 'text-ink-soft')}>
            {!nameCheck.ok ? (showNameError ? EVENTS_COPY.nameErrors[nameCheck.reason] : EVENTS_COPY.folderHintEmpty) : EVENTS_COPY.folderHint(nameCheck.name)}
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="eyebrow">{EVENTS_COPY.tv}</h2>
          <TvStatus view={display} />
        </div>

        {errorMessage ? (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={!canImport}
              aria-describedby={importBlocked ? (importBlocked === blocked ? `${nameHintId}-blocked` : `${nameHintId}-import-blocked`) : undefined}
              onClick={() => void importEvent()}
              className="min-h-12 flex-1 px-4 text-base"
            >
              {pending === 'import' ? EVENTS_COPY.importing : EVENTS_COPY.import}
            </Button>
            <Button type="submit" disabled={!canStart} aria-describedby={blocked ? `${nameHintId}-blocked` : undefined} className="min-h-12 flex-1 px-4 text-base">
              {pending === 'start' ? EVENTS_COPY.starting : EVENTS_COPY.start}
            </Button>
          </div>
          {blocked ? (
            <p id={`${nameHintId}-blocked`} data-testid="start-blocked" className="text-sm text-ink-soft">
              {EVENTS_COPY.blocked[blocked]}
            </p>
          ) : null}
          {importBlocked && importBlocked !== blocked ? (
            <p id={`${nameHintId}-import-blocked`} data-testid="import-blocked" className="text-sm text-ink-soft">
              {EVENTS_COPY.importBlocked[importBlocked]}
            </p>
          ) : null}
        </div>
        {footer}
        </div>

        <div className="flex min-w-0 flex-col gap-3" data-testid="template-column">
        <TemplatePicker
          templates={templates}
          template={template}
          importState={importState}
          layoutRevision={layoutRevision}
          disabled={eventOpen}
          actions={
            onEditLayout ? (
              <Button variant="ghost" className="h-auto min-w-0 max-w-full whitespace-normal text-left" disabled={eventOpen} onClick={() => onEditLayout()}>
                {EVENTS_COPY.editLayout}
              </Button>
            ) : null
          }
          onFile={(file) =>
            void importFile(file).then((ok) => {
              if (ok) onEditLayout?.()
            })
          }
        />


        </div>
      </form>
    </section>
  )
}
