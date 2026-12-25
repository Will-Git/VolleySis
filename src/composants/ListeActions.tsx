import { memo, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { decrire, auteur, nomJoueur, temps } from '../lib/format.ts'
import { EVENEMENTS, GESTES, changerSet, chrono, defGeste, pointsMarques, type Action, type Match, type Resultat } from '../lib/modele.ts'
import { Pastille } from './Pastille.tsx'

export function ListeActions({ match, video, iv, modifier, aller, derniere }: {
  match: Match
  video: RefObject<HTMLVideoElement | null>
  /** Rang de la vidéo affichée. */
  iv: number
  modifier: (f: (m: Match) => Match) => void
  aller: (a: Action) => void
  derniere: string | null
}) {
  const [ouverte, setOuverte] = useState<string | null>(null)
  const liste = useRef<HTMLOListElement>(null)
  const lignes = useMemo(() => {
    const cumul: Record<number, { nous: number; eux: number }> = {}
    const points = pointsMarques(match.actions)
    return chrono(match.actions).map((a) => {
      const s = (cumul[a.set] ??= { nous: 0, eux: 0 })
      const p = points.get(a.id)
      if (p) s[p]++
      return { a, point: p, score: p ? `${s.nous}–${s.eux}` : '' }
    })
  }, [match.actions])

  useEffect(() => {
    if (derniere) liste.current?.querySelector(`[data-id="${derniere}"]`)?.scrollIntoView({ block: 'center' })
  }, [derniere])

  const changer = (id: string, p: Partial<Action>) =>
    modifier((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, ...p } : a)) }))

  return (
    <>
      <h2>Actions <span className="secondaire">{match.actions.length || ''}</span></h2>
      {!lignes.length && <p className="vide">Les actions notées s’afficheront ici. Clique sur une action pour la revoir.</p>}
      <ol className="liste" ref={liste}>
        {lignes.map(({ a, point, score }) => (
          <li key={a.id} data-id={a.id} className={a.id === derniere ? 'recente' : ''}>
            <div className="ligne">
              <button className="voir" onClick={() => aller(a)}>
                <span className="t">{temps(a.t)}</span>
                {a.resultat ? <Pastille code={a.resultat} /> : <i />}
                <span className="quoi">
                  <b>{auteur(a, match)}</b> {decrire(a, match)}{a.maniere && <span className="secondaire"> {a.maniere.toLowerCase()}</span>}
                </span>
                <span className={`score ${point ?? ''}`}>{score && <small>S{a.set}</small>} {score}</span>
              </button>
              {a.type !== 'changement' && <button className="etoile" aria-pressed={!!a.extrait} aria-label="Garder en extrait" title="Garder en extrait" onClick={() => changer(a.id, { extrait: !a.extrait })}>{a.extrait ? '★' : '☆'}</button>}
              <button className="discret" aria-expanded={ouverte === a.id} onClick={() => setOuverte(ouverte === a.id ? null : a.id)}>Corriger</button>
            </div>
            {ouverte === a.id && (
              <Correction a={a} match={match} changer={(p) => changer(a.id, p)}
                changerLeSet={(set) => modifier((m) => ({ ...m, actions: changerSet(m.actions, a.id, set) }))}
                recaler={() => video.current && changer(a.id, { t: Math.round(video.current.currentTime * 100) / 100, video: iv || undefined })}
                supprimer={() => modifier((m) => ({ ...m, actions: m.actions.filter((x) => x.id !== a.id) }))} />
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

const Correction = memo(function Correction({ a, match, changer, changerLeSet, recaler, supprimer }: {
  a: Action
  match: Match
  changer: (p: Partial<Action>) => void
  changerLeSet: (set: number) => void
  recaler: () => void
  supprimer: () => void
}) {
  const geste = defGeste(a.type)
  const joueurs = a.camp === 'nous' ? match.joueurs : match.joueursAdverses
  if (a.type === 'changement') {
    const choisir = (cle: 'joueurId' | 'sortante', libelle: string) => (
      <label>{libelle}
        <select value={a[cle]!} onChange={(e) => changer({ [cle]: e.target.value })}>{match.joueurs.map((j) => <option key={j.id} value={j.id}>{nomJoueur(j)}</option>)}</select>
      </label>
    )
    return (
      <div className="correction">
        {choisir('joueurId', 'Entre')}
        {choisir('sortante', 'Sort')}
        <button onClick={recaler}>Recaler sur la vidéo</button>
        <button className="danger" onClick={supprimer}>Supprimer</button>
      </div>
    )
  }
  return (
    <div className="correction">
      <label>Action
        <select value={a.type} onChange={(e) => {
          const type = e.target.value as Action['type']
          const g = defGeste(type)
          // Une trajectoire ou une zone n'a plus de sens si le geste change.
          const details = { de: undefined, vers: undefined, maniere: undefined, zone: undefined, pointForce: undefined }
          if (!g) return changer({ ...details, type, joueurId: null, resultat: null })
          changer({
            ...details,
            type,
            joueurId: a.joueurId ?? (a.camp === 'nous' ? joueurs[0].id : null),
            resultat: g.resultats.some((r) => r.code === a.resultat) ? a.resultat : g.resultats[0].code,
          })
        }}>
          {[...GESTES, ...EVENEMENTS].map((g) => <option key={g.id} value={g.id}>{g.libelle}</option>)}
        </select>
      </label>
      {geste && <>
        <label>Joueuse
          <select value={a.joueurId ?? ''} onChange={(e) => changer({ joueurId: e.target.value || null })}>
            {a.camp === 'eux' && <option value="">Sans numéro</option>}
            {joueurs.map((j) => <option key={j.id} value={j.id}>{nomJoueur(j)}</option>)}
          </select>
        </label>
        <label>Résultat
          <select value={a.resultat ?? ''} onChange={(e) => changer({ resultat: e.target.value as Resultat })}>
            {geste.resultats.map((r) => <option key={r.code} value={r.code}>{r.libelle}</option>)}
          </select>
        </label>
      </>}
      <label>Point
        <select value={a.pointForce ?? ''} onChange={(e) => changer({ pointForce: (e.target.value || undefined) as Action['pointForce'] })}>
          <option value="">Automatique</option>
          <option value="nous">Pour nous</option>
          <option value="eux">Pour l’adversaire</option>
          <option value="aucun">Aucun</option>
        </select>
      </label>
      <label>Set, à partir d’ici
        <select value={a.set} onChange={(e) => changerLeSet(Number(e.target.value))}>
          {Array.from({ length: Math.max(match.reglages.setsMax, a.set) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      <button onClick={recaler}>Recaler sur la vidéo</button>
      <button className="danger" onClick={supprimer}>Supprimer</button>
    </div>
  )
})
