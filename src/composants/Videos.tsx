import { useState } from 'react'
import { octets, pluriel } from '../lib/format.ts'
import { placerVideo, retirerVideo, type Match, type Video } from '../lib/modele.ts'
import { Dialogue } from './Dialogue.tsx'

/** Passe d'une vidéo du match à l'autre. */
export function OngletsVideos({ videos, courante, ouvertes, choisir, ajouter, regler }: {
  videos: Video[]
  courante: number
  ouvertes: Set<string>
  choisir: (i: number) => void
  ajouter: () => void
  regler: () => void
}) {
  if (!videos.length) return null
  return (
    <div className="onglets-videos">
      <div className="onglets" role="group" aria-label="Vidéo du match">
        {videos.map((v, i) => (
          <button key={v.id} aria-pressed={i === courante} title={v.nom} className={ouvertes.has(v.id) ? '' : 'fermee'} onClick={() => choisir(i)}>
            {videos.length === 1 ? <span className="nom-video">{v.nom}</span> : `Set ${v.set}`}
          </button>
        ))}
      </div>
      <button className="discret" onClick={ajouter}>+ Vidéo</button>
      <button className="discret" onClick={regler}>Gérer</button>
    </div>
  )
}

export function ReglerVideos({ match, modifier, fermer }: { match: Match; modifier: (f: (m: Match) => Match) => void; fermer: () => void }) {
  return (
    <Dialogue titre="Vidéos du match" fermer={fermer}>
      <p className="secondaire">Indique le set filmé au début de chaque vidéo. Les actions déjà notées sur la vidéo suivent.</p>
      <ul className="videos">
        {match.videos.map((v, i) => {
          const siennes = match.actions.filter((a) => (a.video ?? 0) === i)
          const ailleurs = match.actions.filter((a) => a.set === v.set && (a.video ?? 0) !== i)
          return (
            <li key={v.id}>
              <label>Set <select aria-label={`Set de ${v.nom}`} value={v.set} onChange={(e) => modifier((m) => placerVideo(m, v.id, Number(e.target.value)))}>
                {Array.from({ length: Math.max(match.reglages.setsMax, v.set) }, (_, k) => <option key={k}>{k + 1}</option>)}
              </select></label>
              <span className="nom"><b>{v.nom}</b><span className="secondaire">{octets(v.taille)}, {pluriel(siennes.length, 'action')}</span></span>
              {ailleurs.length > 0 && (
                <button onClick={() => modifier((m) => ({ ...m, actions: m.actions.map((a) => (a.set === v.set ? { ...a, video: i || undefined } : a)) }))}>
                  Rattacher {pluriel(ailleurs.length, 'action')} du set {v.set}
                </button>
              )}
              <button className="discret" disabled={siennes.length > 0} title={siennes.length ? 'Des actions sont notées sur cette vidéo' : ''} onClick={() => modifier((m) => retirerVideo(m, v.id))}>Retirer</button>
            </li>
          )
        })}
      </ul>
    </Dialogue>
  )
}

export function Composition({ match, set, depart, valider, fermer }: {
  match: Match
  set: number
  depart: string[] | null
  valider: (l: string[]) => void
  fermer: () => void
}) {
  const [choix, setChoix] = useState(() => new Set(depart))
  const basculer = (id: string) => setChoix((c) => {
    const s = new Set(c)
    if (!s.delete(id)) s.add(id)
    return s
  })
  return (
    <Dialogue titre={`Qui commence le set ${set} ?`} fermer={fermer}>
      <p className="secondaire">Choisis les joueuses sur le terrain, libéro comprise. Les autres passent sur le banc. Les sets suivants reprennent cette composition tant que tu ne la changes pas.</p>
      <div className="maillots">
        {match.joueurs.map((j) => <button key={j.id} aria-pressed={choix.has(j.id)} onClick={() => basculer(j.id)}><b>{j.numero}</b><span>{j.nom}</span></button>)}
      </div>
      <div className="actions">
        <button className="principal" disabled={!choix.size} onClick={() => valider(match.joueurs.filter((j) => choix.has(j.id)).map((j) => j.id))}>Valider ({choix.size})</button>
      </div>
    </Dialogue>
  )
}
