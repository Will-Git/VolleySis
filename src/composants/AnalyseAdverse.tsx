import { useMemo, useState } from 'react'
import { nomJoueur, pluriel } from '../lib/format.ts'
import { MANIERES, type Action, type Joueur, type Score } from '../lib/modele.ts'
import { arrivee, avec, depart, indicateur, repartir } from '../lib/stats.ts'
import { Ajuster } from './Ajuster.tsx'
import { ChoixSet, Statistiques, type Jouer } from './Statistiques.tsx'
import { FlechesActions, Terrain, issue, useRotation } from './Terrain.tsx'

type Vue = 'attaque' | 'service' | 'feuille'

/** Ce que fait l'adversaire, où et comment. */
export function AnalyseAdverse({ joueurs, actions, sets, jouer, lisible = () => true }: {
  joueurs: Joueur[]
  actions: Action[]
  sets: Score[]
  jouer?: Jouer
  lisible?: (a: Action) => boolean
}) {
  const [vue, setVue] = useState<Vue>('attaque')
  const onglets = (
    <div className="onglets" role="group" aria-label="Choisir l’analyse">
      {([['attaque', 'Attaques'], ['service', 'Services'], ['feuille', 'Feuille de stats']] as const).map(([v, t]) => (
        <button key={v} aria-pressed={vue === v} onClick={() => setVue(v)}>{t}</button>
      ))}
    </div>
  )
  return (
    <div className="stats">
      {onglets}
      {vue === 'feuille'
        ? <Statistiques camp="eux" joueurs={joueurs} actions={actions} sets={sets} jouer={jouer} lisible={lisible} />
        : <Trajectoires key={vue} type={vue} joueurs={joueurs} actions={actions} sets={sets} jouer={jouer} lisible={lisible} />}
    </div>
  )
}

function Trajectoires({ type, joueurs, actions, sets, jouer, lisible }: {
  type: 'attaque' | 'service'
  joueurs: Joueur[]
  actions: Action[]
  sets: Score[]
  jouer?: Jouer
  lisible: (a: Action) => boolean
}) {
  const [set, setSet] = useState(0)
  const [joueuse, setJoueuse] = useState('')
  const [zone, setZone] = useState(0)
  const [maniere, setManiere] = useState('')
  const [resultat, setResultat] = useState('')
  const { rotation, tourner } = useRotation()

  const nom = (id: string | null) => nomJoueur(joueurs.find((j) => j.id === id)) || 'Sans numéro'
  const toutes = useMemo(() => actions.filter((a) => a.camp === 'eux' && a.type === type), [actions, type])
  const duSet = set ? toutes.filter((a) => a.set === set) : toutes
  const filtrees = duSet.filter(
    (a) =>
      (!joueuse || (a.joueurId ?? '?') === joueuse) &&
      (!zone || depart(a) === zone) &&
      (!maniere || a.maniere === maniere) &&
      (!resultat || issue(a) === resultat),
  )
  const mot = type === 'attaque' ? 'attaque' : 'service'
  const pc = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)} %` : '')
  const voir = (liste: Action[], titre: string, texte: string | number) => {
    const l = liste.filter(lisible)
    return jouer && l.length ? <button className="chiffre" title={`Voir ${pluriel(l.length, 'passage')}`} onClick={() => jouer(l, titre)}>{texte}</button> : texte
  }
  const arrivees = new Map(repartir(filtrees, arrivee).map((r) => [r.cle, r.actions.length]))
  const tracees = filtrees.filter((a) => a.de && a.vers)
  const maxi = Math.max(1, ...[1, 2, 3, 4, 5, 6].map((z) => arrivees.get(z) ?? 0))
  const parJoueuse = repartir(duSet, (a) => a.joueurId ?? '?')
  const parTrajet = repartir(filtrees, (a) => (depart(a) && arrivee(a) ? `${depart(a)} → ${arrivee(a)}` : null))
  const parManiere = repartir(filtrees, (a) => a.maniere ?? null)

  if (!toutes.length)
    return <p className="vide">Aucun{type === 'attaque' ? 'e attaque' : ' service'} de l’adversaire pour l’instant. Dans la saisie, passe sur « Adversaire », puis note le départ et l’arrivée sur le terrain.</p>

  return (
    <>
      <div className="filtres">
        <ChoixSet sets={sets} set={set} choisir={setSet} />
        <label>Joueuse<select value={joueuse} onChange={(e) => setJoueuse(e.target.value)}><option value="">Toutes</option>{parJoueuse.map((r) => <option key={r.cle} value={r.cle}>{nom(r.cle === '?' ? null : r.cle)}</option>)}</select></label>
        <label>Départ<select value={zone} onChange={(e) => setZone(Number(e.target.value))}><option value={0}>Toutes les zones</option>{(type === 'attaque' ? [4, 3, 2, 5, 6, 1] : [5, 6, 1]).map((z) => <option key={z} value={z}>Zone {z}</option>)}</select></label>
        <label>{type === 'attaque' ? 'Frappe' : 'Type'}<select value={maniere} onChange={(e) => setManiere(e.target.value)}><option value="">Toutes</option>{MANIERES[type]!.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Issue<select value={resultat} onChange={(e) => setResultat(e.target.value)}><option value="">Toutes</option><option value="gagnant">Points</option><option value="enjeu">En jeu</option><option value="faute">Fautes</option></select></label>
        <button onClick={tourner}>Pivoter le terrain</button>
      </div>
      <div className="carte">
        <div className="carte-terrain">
          <Terrain rotation={rotation} etiquette={`${pluriel(tracees.length, mot)} de l’adversaire sur le terrain`} zones={{
            camp: 'nous',
            texte: (z) => (arrivees.has(z) ? `${Math.round((arrivees.get(z)! / tracees.length) * 100)} %` : ''),
            intensite: (z) => ((arrivees.get(z) ?? 0) / maxi) * 0.28,
          }}>
            <FlechesActions actions={tracees} voir={jouer && ((a) => lisible(a) && jouer([a], `Adv. ${nom(a.joueurId)}, ${mot}`))} />
          </Terrain>
          <ul className="cles">
            <li><svg viewBox="0 0 30 8"><path className="gagnant" d="M0 4H30" /></svg>Point</li>
            <li><svg viewBox="0 0 30 8"><path className="enjeu" d="M0 4H30" /></svg>En jeu</li>
            <li><svg viewBox="0 0 30 8"><path className="faute" d="M0 4H30" /></svg>Faute</li>
          </ul>
          <p className="secondaire">Pourcentages : où arrive le ballon chez nous.{tracees.length < filtrees.length && ` ${filtrees.length - tracees.length} sans trajectoire.`}</p>
        </div>
        <Ajuster><div className="tableaux">
          <table>
            <thead><tr><th scope="col">Joueuse</th><th scope="col">Total</th><th scope="col">Points</th><th scope="col">Fautes</th><th scope="col">Eff.</th><th scope="col">Trajet favori</th></tr></thead>
            <tbody>
              {parJoueuse.map(({ cle, actions: l }) => {
                const n = nom(cle === '?' ? null : cle)
                const favori = repartir(l, (a) => (depart(a) && arrivee(a) ? `${depart(a)} → ${arrivee(a)}` : null))[0]
                return (
                  <tr key={cle} className={joueuse === cle ? 'choisie' : ''}>
                    <th scope="row"><button className="chiffre" aria-pressed={joueuse === cle} title="Filtrer le terrain" onClick={() => setJoueuse(joueuse === cle ? '' : cle)}>{n}</button></th>
                    <td>{voir(l, `Adv. ${n}, ${mot}s`, l.length)}</td>
                    <td>{voir(avec(l, '++'), `Adv. ${n}, points`, avec(l, '++').length || '')}</td>
                    <td>{voir(avec(l, '-'), `Adv. ${n}, fautes`, avec(l, '-').length || '')}</td>
                    <td>{indicateur(type, l).texte}</td>
                    <td>{favori && voir(favori.actions, `Adv. ${n}, ${favori.cle}`, `${favori.cle} (${pc(favori.actions.length, l.length)})`)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <table>
            <thead><tr><th scope="col">Trajet</th><th scope="col">Total</th><th scope="col">Part</th><th scope="col">Points</th></tr></thead>
            <tbody>
              {parTrajet.slice(0, 8).map(({ cle, actions: l }) => (
                <tr key={cle}><th scope="row">{cle}</th><td>{voir(l, `Trajet ${cle}`, l.length)}</td><td>{pc(l.length, tracees.length)}</td><td>{avec(l, '++').length || ''}</td></tr>
              ))}
            </tbody>
          </table>
          {parManiere.length > 0 && (
            <table>
              <thead><tr><th scope="col">{type === 'attaque' ? 'Frappe' : 'Type de service'}</th><th scope="col">Total</th><th scope="col">Part</th><th scope="col">Points</th></tr></thead>
              <tbody>
                {parManiere.map(({ cle, actions: l }) => (
                  <tr key={cle}><th scope="row">{cle}</th><td>{voir(l, cle, l.length)}</td><td>{pc(l.length, filtrees.length)}</td><td>{avec(l, '++').length || ''}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div></Ajuster>
      </div>
    </>
  )
}
