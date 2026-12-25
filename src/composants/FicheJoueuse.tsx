import { useState } from 'react'
import { pluriel } from '../lib/format.ts'
import { GESTES, type Action, type Joueur, type Score } from '../lib/modele.ts'
import { avec, indicateur, repartir, statistiques, titreIndicateur } from '../lib/stats.ts'
import { niveau, signe } from './Pastille.tsx'
import { ChoixSet } from './Statistiques.tsx'

/** Les statistiques d'une seule joueuse, geste par geste, lisibles sur un téléphone. */
export function FicheJoueuse({ joueur, actions, sets }: { joueur: Joueur; actions: Action[]; sets: Score[] }) {
  const [set, setSet] = useState(0)
  const ligne = statistiques([joueur], set ? actions.filter((a) => a.set === set) : actions, 'nous').lignes[0]
  const zones = ligne ? repartir(ligne.gestes.passe, (a) => a.zone ?? null) : []
  return (
    <div className="fiche">
      <ChoixSet sets={sets} set={set} choisir={setSet} />
      {!ligne && <p className="vide">Aucune action notée dans ce set.</p>}
      <ul>
        {ligne && GESTES.filter((g) => ligne.gestes[g.id].length).map((g) => {
          const liste = ligne.gestes[g.id]
          const i = indicateur(g.id, liste)
          return (
            <li key={g.id}>
              <h3>{g.libelle} <span className="secondaire">{pluriel(liste.length, 'action')}</span></h3>
              <p className={`indic ${i.avis}`}><b>{i.texte}</b> <span className="secondaire">{titreIndicateur(g.id)}</span></p>
              <ul className="details">
                {g.resultats.map((r) => ({ r, n: avec(liste, r.code).length })).filter((x) => x.n).map(({ r, n }) => (
                  <li key={r.code}><span className={`case ${niveau(r.code)}`} title={signe(r.code)}>{n}</span> {r.libelle}</li>
                ))}
              </ul>
              {g.id === 'passe' && zones.length > 0 && (
                <p className="secondaire">Zones servies : {zones.map((z) => `${z.cle} (${z.actions.length})`).join(', ')}</p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
