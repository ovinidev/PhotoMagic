import { useEffect, useState } from 'react'
import type { SessionState } from '@shared/ipc'

export type SessionStateView = { status: 'loading' } | { status: 'ready'; value: SessionState } | { status: 'error' }

/**
 * The event and its round as main sees it (main is the source of truth, DESIGN §2), kept current by
 * `session:state`. Both windows use it. A push supersedes the initial read and any retry.
 */
export function useSessionState(): [SessionStateView, () => void] {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<SessionStateView>({ status: 'loading' })

  useEffect(() => {
    let active = true
    let pushed = false
    const unsubscribe = window.fotomagica.session.onState((value) => {
      pushed = true
      if (active) setState({ status: 'ready', value })
    })
    window.fotomagica.session
      .getState()
      // An event that arrived first is newer than this answer.
      .then((value) => active && !pushed && setState({ status: 'ready', value }))
      .catch(() => active && !pushed && setState({ status: 'error' }))
    return () => {
      active = false
      unsubscribe()
    }
  }, [attempt])

  return [state, () => {
    setState({ status: 'loading' })
    setAttempt((previous) => previous + 1)
  }]
}
