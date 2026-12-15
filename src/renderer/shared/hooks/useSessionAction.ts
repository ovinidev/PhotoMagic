import { useRef, useState } from 'react'

export function useSessionAction() {
  const locked = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)

  async function run(action: () => unknown, exclusive = false) {
    if (locked.current) return
    if (exclusive) {
      locked.current = true
      setPending(true)
    }
    setError(false)
    try {
      await action()
    } catch {
      setError(true)
    } finally {
      if (exclusive) {
        locked.current = false
        setPending(false)
      }
    }
  }

  return { run, pending, error }
}
