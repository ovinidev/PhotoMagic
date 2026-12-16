import { SessionError } from '@renderer/shared/components/SessionError'
import { useCallback, useEffect, useState } from 'react'
import logoUrl from '@brand/logo.png'
import { CameraAlert } from '@renderer/features/camera'
import { PrinterAlert } from '@renderer/features/print'
import { EndEventButton, RoundScreen, SESSION_COPY } from '@renderer/features/session'
import { Button } from '@renderer/shared/components/ui/button'
import { useSessionState } from '@renderer/shared/hooks/useSessionState'
import { formatDiskStorage, isDiskSpaceLow } from '@shared/diskStorage'
import type { DiskStorage, UpdateStatus } from '@shared/ipc'
import { cn } from '@renderer/shared/utils/cn'
import { useAppVersion, type AppVersionState } from './hooks/useAppVersion'
import { useDiskStorage } from './hooks/useDiskStorage'
import { useUpdateStatus } from './hooks/useUpdateStatus'
import { useZoom } from './hooks/useZoom'
import { HomePage } from './pages/HomePage'

function VersionLabel({ state }: { state: AppVersionState }) {
  switch (state.status) {
    case 'loading':
      return <span>Carregando versão…</span>
    case 'error':
      return <span className="text-danger">Não foi possível ler a versão do app</span>
    case 'ready':
      return <span className="tabular-nums">Versão {state.value.version}</span>
  }
}

/** Discreet line next to the version (RNF09): nothing unless an update is downloading, waiting for the event to end or restarting. */
function UpdateLabel({ status }: { status: UpdateStatus }) {
  switch (status.kind) {
    case 'idle':
      return null
    case 'downloading':
      return (
        <span data-testid="update-status" className="tabular-nums">
          Baixando atualização {status.version} ({status.percent}%)
        </span>
      )
    case 'ready':
      return (
        <span data-testid="update-status">
          {status.restarting
            ? `Atualização ${status.version}: reiniciando para instalar…`
            : `Atualização ${status.version} pronta: o app reinicia sozinho para instalar quando nenhum evento estiver aberto`}
        </span>
      )
  }
}

/** Operator-only disk storage indicator; hides quietly when unreadable and highlights low space. */
function DiskStorageLabel({ storage }: { storage: DiskStorage }) {
  if (!storage || storage.totalBytes <= 0) return null
  const low = isDiskSpaceLow(storage)
  const text = formatDiskStorage(storage)
  return (
    <span
      data-testid="disk-storage"
      data-low={low ? 'true' : 'false'}
      className={cn('tabular-nums', low && 'font-medium text-danger')}
    >
      {low ? `Espaço baixo: ${text}` : text}
    </span>
  )
}

/** Discreet header button that downloads printer + QR error logs into one file. */
function DownloadLogsButton() {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')

  useEffect(() => {
    if (state !== 'saved') return
    const timer = window.setTimeout(() => setState((current) => current === 'saved' ? 'idle' : current), 4000)
    return () => window.clearTimeout(timer)
  }, [state])

  const onClick = useCallback(() => {
    setState('saving')
    window.fotomagica.app
      .downloadLogs()
      .then((result) => {
        if (result.status === 'saved') setState('saved')
        else if (result.status === 'cancelled') setState('idle')
        else setState('error')
      })
      .catch(() => setState('error'))
  }, [])

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        data-testid="download-logs-button"
        onClick={onClick}
        disabled={state === 'saving'}
        className="cursor-pointer rounded px-2 py-0.5 text-[13px] text-ink-soft underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
      >
        {state === 'saving' ? 'Salvando logs…' : 'Baixar logs'}
      </button>
      {state === 'saved' ? (
        <span role="status" data-testid="download-logs-notice" className="text-xs text-ink-soft">
          Logs salvos
        </span>
      ) : null}
      {state === 'error' ? (
        <span role="alert" data-testid="download-logs-notice" className="text-xs text-danger">
          Erro ao salvar logs
        </span>
      ) : null}
    </span>
  )
}

/** Startup (RNF12): the full logo, centered, until main says whether an event is open. */
function Splash() {
  return (
    <div data-testid="startup-splash" className="flex flex-1 items-center justify-center">
      <img src={logoUrl} alt="Foto Mágica" className="h-56 w-auto" draggable={false} />
    </div>
  )
}

/**
 * Laptop window shell: header with the symbol (and the event name while one is open), the app
 * version and update status, then the page. With an event open the page is the round, until the operator
 * goes home without ending it: then home shows `Continuar evento`. The event itself lives in main and on the TV.
 */
export function OperatorApp() {
  const version = useAppVersion()
  const update = useUpdateStatus()
  // Mounts the Ctrl + / Ctrl − / Ctrl 0 and Ctrl + wheel zoom handlers (DESIGN §3); there are no header buttons.
  useZoom()
  const [sessionView, retry] = useSessionState()
  const session = sessionView.status === 'ready' && sessionView.value.kind === 'event' ? sessionView.value : null
  const [atHome, setAtHome] = useState(false)
  // Any new event opens on its own screen.
  if (atHome && !session) setAtHome(false)
  const diskStorage = useDiskStorage(`${session?.name ?? ''}:${session?.phase.kind ?? ''}`)

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg text-ink">
      {/*
        No branded header: the create-event card already carries the logo and the name. The version and
        update status sit alone in the top-right corner; during an event the same top row adds the event
        name and the controls the operator needs (`Voltar ao início` beside the name, far from `Encerrar evento`,
        and the alerts), still without a logo. At home during an event, `Continuar evento` is in the top-right corner.
      */}
      {session && !atHome ? (
        <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
          <Button variant="ghost" onClick={() => setAtHome(true)}>
            {SESSION_COPY.goHome}
          </Button>
          <p data-testid="event-title" className="flex min-w-0 flex-1 basis-32 items-baseline truncate">
            <span className="font-display truncate text-2xl text-ink" title={session.name}>{session.name}</span>
          </p>
          <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[13px] text-ink-soft">
            <UpdateLabel status={update} />
            <DiskStorageLabel storage={diskStorage} />
            <DownloadLogsButton />
            <span data-testid="app-version">
              <VersionLabel state={version} />
            </span>
            <CameraAlert />
            <PrinterAlert />
            <EndEventButton />
          </div>
        </div>
      ) : (
        <div className={cn('flex min-h-9 shrink-0 flex-wrap items-center justify-end gap-4 px-6 text-[13px] text-ink-soft', session && 'py-2')}>
          <UpdateLabel status={update} />
          <DiskStorageLabel storage={diskStorage} />
          <DownloadLogsButton />
          <span data-testid="app-version">
            <VersionLabel state={version} />
          </span>
          {session ? (
            <>
              <CameraAlert />
              <PrinterAlert />
              <Button title={session.name} onClick={() => setAtHome(false)}>
                {SESSION_COPY.continueEvent}
              </Button>
            </>
          ) : null}
        </div>
      )}
      <main className="flex min-h-0 flex-1 justify-center overflow-auto">
        {sessionView.status === 'loading' ? <Splash /> : sessionView.status === 'error' ? <SessionError retry={retry} /> : session && !atHome ? <RoundScreen session={session} /> : <HomePage eventOpen={session !== null} />}
      </main>
      {/* DESIGN §17: the event gallery QR, under the page so it never adds a vertical scroll. */}
    </div>
  )
}
