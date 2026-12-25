import { useCallback, useMemo, useState } from 'react'
import { nomJoueur, pluriel } from '../lib/format.ts'
import { GESTES, POSTES, type Action, type Camp, type DefGeste, type Geste, type Joueur, type Score } from '../lib/modele.ts'
import { avec, indicateur, repartir, statistiques, titreIndicateur, type LigneStats } from '../lib/stats.ts'
import { Ajuster, mesurerEtroit } from './Ajuster.tsx'
import { niveau, signe } from './Pastille.tsx'
import { Terrain } from './Terrain.tsx'

export type Jouer = (actions: Action[], titre: string) => void

export function ChoixSet({ sets, set, choisir }: { sets: Score[]; set: number; choisir: (s: number) => void }) {
  return (
    <div className="onglets" role="group" aria-label="Choisir un set">
      <button aria-pressed={set === 0} onClick={() => choisir(0)}>Match</button>
      {sets.map((s) => (
        <button key={s.set} aria-pressed={set === s.set} onClick={() => choisir(s.set)}>Set {s.set} <b>{s.nous}–{s.eux}</b></button>
      ))}
    </div>
  )
}

/** Feuille de statistiques d'une équipe, sur le modèle de la feuille du club. */
export function Statistiques({ camp, joueurs, actions, sets, jouer, lisible = () => true }: {
  camp: Camp
  joueurs: Joueur[]
  actions: Action[]
  sets: Score[]
  /** Absent : statistiques seules, rien n'est cliquable. */
  jouer?: Jouer
  /** Filtre les actions qui ont une vidéo à montrer. */
  lisible?: (a: Action) => boolean
}) {
  const [set, setSet] = useState(0)
  const [vue, setVue] = useState<'joueuses' | 'sets' | 'distribution'>('joueuses')
  const [etroit, setEtroit] = useState(false)
  const [geste, setGeste] = useState<Geste>('attaque')
  const mesurer = useCallback((el: HTMLElement | null) => mesurerEtroit(el, setEtroit), [])
  // Sur un petit écran, un geste à la fois : le tableau tient toujours dans la largeur.
  const gestes = etroit ? GESTES.filter((g) => g.id === geste) : GESTES
  const retenues = useMemo(() => (set ? actions.filter((a) => a.set === set) : actions), [actions, set])
  const { lignes, total } = useMemo(() => statistiques(joueurs, retenues, camp), [joueurs, retenues, camp])
  const parSet = useMemo(
    () => sets.map((s) => ({ s, l: statistiques([], actions.filter((a) => a.set === s.set), camp).total })),
    [sets, actions, camp],
  )
  const passes = total.gestes.passe.filter((a) => a.zone)

  const lien = (liste: Action[], texte: string | number, titre: string) => {
    const jouables = liste.filter(lisible)
    if (!jouer || !jouables.length) return texte
    return (
      <button className="chiffre" title={`Voir ${pluriel(jouables.length, 'passage')}`} aria-label={`${texte}, ${titre}, voir ${pluriel(jouables.length, 'passage')}`} onClick={() => jouer(jouables, titre)}>{texte}</button>
    )
  }
  const cellules = (l: LigneStats, qui: string) =>
    gestes.flatMap((g) => {
      const liste = l.gestes[g.id]
      const i = indicateur(g.id, liste)
      return [
        ...g.resultats.map((r, k) => {
          const x = avec(liste, r.code)
          return (
            <td key={g.id + r.code} className={k ? '' : 'debut'}>
              {x.length > 0 && <span className={`case ${niveau(r.code)}`}>{lien(x, x.length, `${qui}, ${g.libelle.toLowerCase()} : ${r.libelle.toLowerCase()}`)}</span>}
            </td>
          )
        }),
        <td key={g.id} className={`indic ${i.avis}`}>{i.texte && <>{lien(liste, i.texte, `${qui}, ${g.libelle.toLowerCase()}`)}<small>{liste.length}</small></>}</td>,
      ]
    })
  const entete = (g: DefGeste) => [
    ...g.resultats.map((r, k) => <th key={g.id + r.code} scope="col" title={r.libelle} className={k ? '' : 'debut'}>{signe(r.code)}</th>),
    <th key={g.id} scope="col" className="indic">{titreIndicateur(g.id)}</th>,
  ]
  const colonnes = 1 + gestes.reduce((n, g) => n + g.resultats.length + 1, 0)
  const postes = [...POSTES, ''].map((p) => ({ p, l: lignes.filter((x) => (POSTES.includes(x.joueur!.poste) ? x.joueur!.poste : '') === p) })).filter((x) => x.l.length)

  if (!actions.some((a) => a.camp === camp))
    return <p className="vide">{camp === 'nous' ? 'Les statistiques de l’équipe apparaîtront dès la première action notée.' : 'Aucune action de l’adversaire n’est notée.'}</p>

  const tete = (
    <thead>
      <tr><th rowSpan={2} scope="col">{camp === 'nous' ? 'Joueuse' : 'Adversaire'}</th>{gestes.map((g) => <th key={g.id} colSpan={g.resultats.length + 1} scope="colgroup" className="debut">{g.libelle}</th>)}</tr>
      <tr>{gestes.flatMap(entete)}</tr>
    </thead>
  )
  const vues = [
    ['joueuses', 'Joueuses'],
    ...(parSet.length > 1 ? [['sets', 'Set par set']] : []),
    ...(passes.length ? [['distribution', 'Distribution']] : []),
  ] as [typeof vue, string][]
  const visible = vues.some(([v]) => v === vue) ? vue : 'joueuses'
  /** Les vues masquées à l'écran sortent quand même à l'impression. */
  const classe = (v: typeof vue) => `vue ${visible === v ? '' : 'masquee'}`

  return (
    <div className="stats" ref={mesurer}>
      <div className="reglages">
        <div className="onglets" role="group" aria-label="Choisir la vue">
          {vues.map(([v, t]) => <button key={v} aria-pressed={visible === v} onClick={() => setVue(v)}>{t}</button>)}
        </div>
        {visible !== 'sets' && <ChoixSet sets={sets} set={set} choisir={setSet} />}
        {etroit && visible !== 'distribution' && (
          <select aria-label="Geste" value={geste} onChange={(e) => setGeste(e.target.value as Geste)}>{GESTES.map((g) => <option key={g.id} value={g.id}>{g.libelle}</option>)}</select>
        )}
        <Lecture />
      </div>

      <section className={classe('joueuses')}>
        <Ajuster>
          <table className="feuille">
            {tete}
            {postes.map(({ p, l }) => (
              <tbody key={p}>
                {(p || postes.length > 1) && <tr className="poste"><th colSpan={colonnes} scope="colgroup"><span>{p || 'Sans poste'}{p && p !== 'Libéro' && l.length > 1 ? 's' : ''}</span></th></tr>}
                {l.map((x) => <tr key={x.joueur!.id}><th scope="row">{nomJoueur(x.joueur)}</th>{cellules(x, nomJoueur(x.joueur))}</tr>)}
              </tbody>
            ))}
            <tfoot><tr><th scope="row">Équipe</th>{cellules(total, 'Équipe')}</tr></tfoot>
          </table>
        </Ajuster>
      </section>

      {parSet.length > 1 && (
        <section className={classe('sets')}>
          <h3 className="papier">Set par set</h3>
          <Ajuster>
            <table className="feuille">
              {tete}
              <tbody>{parSet.map(({ s, l }) => <tr key={s.set}><th scope="row">Set {s.set}</th>{cellules(l, `Set ${s.set}`)}</tr>)}</tbody>
            </table>
          </Ajuster>
        </section>
      )}

      {passes.length > 0 && (
        <section className={classe('distribution')}>
          <h3 className="papier">Distribution</h3>
          <Ajuster>
            <div className="distribution">
              <div>
                <p className="secondaire">{pluriel(passes.length, 'passe')} avec une zone.</p>
                <dl>
                  {([['Avant (4, 3, 2)', [4, 3, 2]], ['Arrière (5, 6, 1)', [5, 6, 1]]] as const).map(([titre, z]) => {
                    const n = passes.filter((a) => (z as readonly number[]).includes(a.zone!)).length
                    return <div key={titre}><dt>{titre}</dt><dd>{Math.round((n / passes.length) * 100)} %</dd></div>
                  })}
                </dl>
              </div>
              <CarteZones actions={passes} />
            </div>
          </Ajuster>
        </section>
      )}
    </div>
  )
}

function CarteZones({ actions }: { actions: Action[] }) {
  const n = new Map(repartir(actions, (a) => a.zone ?? null).map((r) => [r.cle, r.actions.length]))
  const max = Math.max(...n.values())
  return (
    <div className="demi">
      <Terrain etiquette="Répartition des passes par zone" zones={{
        camp: 'nous',
        texte: (z) => (n.has(z) ? `${Math.round((n.get(z)! / actions.length) * 100)} %` : ''),
        intensite: (z) => ((n.get(z) ?? 0) / max) * 0.9,
      }} />
    </div>
  )
}

const Lecture = () => (
  <details className="menu aide">
    <summary>Lire les chiffres</summary>
    <div>
    <dl className="lexique">
      {GESTES.map((g) => <div key={g.id}><dt>{g.libelle}</dt><dd>{g.resultats.map((r) => `${signe(r.code)} ${r.libelle.toLowerCase()}`).join(', ')}</dd></div>)}
      <div><dt>Service, attaque, bloc</dt><dd>Eff. = (++ moins −) ÷ total</dd></div>
      <div><dt>Défense</dt><dd>Eff. = (+ moins −) ÷ total</dd></div>
      <div><dt>Réception</dt><dd>Moyenne sur 3 : − vaut 0, 0 vaut 1, + vaut 2, ++ vaut 3</dd></div>
      <div><dt>Passe</dt><dd>Réussite = (M+ et P+) ÷ total. M : manchette, P : passe haute</dd></div>
    </dl>
    <p>Le petit chiffre est le nombre d’actions. Indicateur souligné en jaune : bon repère. En rouge : à travailler.</p>
    </div>
  </details>
)
