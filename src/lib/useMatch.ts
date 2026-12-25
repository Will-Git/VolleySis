import { useCallback, useEffect, useRef, useState } from 'react'
import type { Match } from './modele.ts'
import { ErreurApi, matchs } from './stockage.ts'

export type Etat = 'enregistre' | 'en_cours' | 'erreur' | 'conflit'

/** Charge un match et enregistre chaque modification, une requête à la fois. */
export function useMatch(id: string) {
  const [match, setMatch] = useState<Match | null>(null)
  const [etat, setEtat] = useState<Etat>('enregistre')
  const [erreur, setErreur] = useState('')
  const actuel = useRef<Match | null>(null)
  const sale = useRef(false)
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined)
  const envoi = useRef<Promise<void> | null>(null)
  const bloque = useRef(false)

  useEffect(() => {
    let vivant = true
    matchs.lire(id).then(
      (m) => {
        if (!vivant) return
        actuel.current = m
        setMatch(m)
      },
      (e: Error) => vivant && setErreur(e.message),
    )
    return () => void (vivant = false)
  }, [id])

  const envoyer = useCallback(async (): Promise<void> => {
    clearTimeout(minuteur.current)
    if (envoi.current) await envoi.current
    if (!sale.current || bloque.current) return
    if (envoi.current) return envoyer()
    envoi.current = (async () => {
      sale.current = false
      try {
        const suite = await matchs.enregistrer(actuel.current!)
        actuel.current = { ...actuel.current!, ...suite }
        setMatch(actuel.current)
        if (!sale.current) setEtat('enregistre')
      } catch (e) {
        sale.current = true
        if (e instanceof ErreurApi && e.statut === 409) {
          bloque.current = true
          setEtat('conflit')
        } else {
          setEtat('erreur')
          minuteur.current = setTimeout(envoyer, 5000)
        }
      } finally {
        envoi.current = null
      }
    })()
    await envoi.current
  }, [])

  const modifier = useCallback(
    (f: (m: Match) => Match) => {
      if (!actuel.current) return
      actuel.current = f(actuel.current)
      setMatch(actuel.current)
      sale.current = true
      if (bloque.current) return
      setEtat('en_cours')
      clearTimeout(minuteur.current)
      minuteur.current = setTimeout(envoyer, 500)
    },
    [envoyer],
  )

  /** Attend que tout soit enregistré. Lève une erreur si ce n'est pas possible. */
  const sauver = useCallback(async () => {
    await envoyer()
    if (sale.current) throw new Error('Le match n’a pas pu être enregistré.')
  }, [envoyer])

  useEffect(() => {
    const retenir = (e: BeforeUnloadEvent) => sale.current && e.preventDefault()
    addEventListener('beforeunload', retenir)
    return () => {
      removeEventListener('beforeunload', retenir)
      void envoyer()
    }
  }, [envoyer])

  return { match, etat, erreur, modifier, sauver }
}
