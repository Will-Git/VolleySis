import { useCallback, useEffect, useRef, useState } from 'react'
import type { Match } from './model.ts'
import { ApiError, matches } from './storage.ts'

export type SaveState = 'saved' | 'saving' | 'error' | 'conflict'

/** Loads a match and saves every change, one request at a time. */
export function useMatch(id: string) {
  const [match, setMatch] = useState<Match | null>(null)
  const [state, setState] = useState<SaveState>('saved')
  const [error, setError] = useState('')
  const current = useRef<Match | null>(null)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const sending = useRef<Promise<void> | null>(null)
  const blocked = useRef(false)

  useEffect(() => {
    let alive = true
    matches.read(id).then(
      (m) => {
        if (!alive) return
        current.current = m
        setMatch(m)
      },
      (e: Error) => alive && setError(e.message),
    )
    return () => void (alive = false)
  }, [id])

  const send = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current)
    if (sending.current) await sending.current
    if (!dirty.current || blocked.current) return
    if (sending.current) return send()
    sending.current = (async () => {
      dirty.current = false
      try {
        const saved = await matches.save(current.current!)
        current.current = { ...current.current!, ...saved }
        setMatch(current.current)
        if (!dirty.current) setState('saved')
      } catch (e) {
        dirty.current = true
        if (e instanceof ApiError && e.status === 409) {
          blocked.current = true
          setState('conflict')
        } else {
          setState('error')
          timer.current = setTimeout(send, 5000)
        }
      } finally {
        sending.current = null
      }
    })()
    await sending.current
  }, [])

  const update = useCallback(
    (f: (m: Match) => Match) => {
      if (!current.current) return
      current.current = f(current.current)
      setMatch(current.current)
      dirty.current = true
      if (blocked.current) return
      setState('saving')
      clearTimeout(timer.current)
      timer.current = setTimeout(send, 500)
    },
    [send],
  )

  /** Waits until everything is saved. Throws when that is not possible. */
  const save = useCallback(async () => {
    await send()
    if (dirty.current) throw new Error('The match could not be saved.')
  }, [send])

  useEffect(() => {
    const hold = (e: BeforeUnloadEvent) => dirty.current && e.preventDefault()
    addEventListener('beforeunload', hold)
    return () => {
      removeEventListener('beforeunload', hold)
      void send()
    }
  }, [send])

  return { match, state, error, update, save }
}
