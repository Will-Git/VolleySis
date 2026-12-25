import { GESTES, type Action, type Camp, type Geste, type Joueur, type Resultat } from './modele.ts'
import { destination, zoneDe, type Destination } from './terrain.ts'

export type ParGeste = Record<Geste, Action[]>
export interface LigneStats {
  joueur: Joueur | null
  gestes: ParGeste
}

function ligne(joueur: Joueur | null, actions: Action[]): LigneStats {
  const gestes = Object.fromEntries(GESTES.map((g) => [g.id, actions.filter((a) => a.type === g.id)])) as ParGeste
  return { joueur, gestes }
}

/** Une ligne par joueuse qui a joué, et le total de l'équipe. Les actions sans numéro ne comptent que dans le total. */
export function statistiques(joueurs: Joueur[], actions: Action[], camp: Camp) {
  const siennes = actions.filter((a) => a.camp === camp && GESTES.some((g) => g.id === a.type))
  return {
    lignes: joueurs.map((j) => ligne(j, siennes.filter((a) => a.joueurId === j.id))).filter((l) => GESTES.some((g) => l.gestes[g.id].length)),
    total: ligne(null, siennes),
  }
}

export const avec = (actions: Action[], ...codes: Resultat[]) =>
  actions.filter((a) => a.resultat !== null && codes.includes(a.resultat))

export interface Indicateur {
  texte: string
  avis: 'bon' | 'faible' | ''
}

const TITRES: Record<Geste, string> = {
  service: 'Eff.',
  reception: 'Moy. /3',
  passe: 'Réus.',
  attaque: 'Eff.',
  bloc: 'Eff.',
  defense: 'Eff.',
}
export const titreIndicateur = (g: Geste) => TITRES[g]

// Repères de la feuille de statistiques du club : au-dessus du premier c'est bon, sous le second c'est à travailler.
const SEUILS = { attaque: [25, 0], defense: [20, -10], service: [5, -10], bloc: [10, -10], passe: [80, 60], reception: [2, 1.5] }

export function indicateur(geste: Geste, actions: Action[]): Indicateur {
  const total = actions.length
  if (!total) return { texte: '', avis: '' }
  const n = (...codes: Resultat[]) => avec(actions, ...codes).length
  const [bon, faible] = SEUILS[geste]
  const avis = (v: number): Indicateur['avis'] => (v >= bon ? 'bon' : v < faible ? 'faible' : '')

  if (geste === 'reception') {
    const m = (n('0') + 2 * n('+') + 3 * n('++')) / total
    return { texte: m.toFixed(1).replace('.', ','), avis: avis(m) }
  }
  if (geste === 'passe') {
    const v = Math.round((n('M+', 'P+') / total) * 100)
    return { texte: `${v} %`, avis: avis(v) }
  }
  const v = Math.round(((n(geste === 'defense' ? '+' : '++') - n('-')) / total) * 100)
  return { texte: `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} %`, avis: avis(v) }
}

/** Regroupe des actions et les classe de la plus fréquente à la moins fréquente. */
export function repartir<C extends string | number>(actions: Action[], cle: (a: Action) => C | null) {
  const m = new Map<C, Action[]>()
  for (const a of actions) {
    const c = cle(a)
    if (c !== null) m.set(c, [...(m.get(c) ?? []), a])
  }
  return [...m].map(([cle, actions]) => ({ cle, actions })).sort((a, b) => b.actions.length - a.actions.length)
}

export const depart = (a: Action) => (a.de ? zoneDe(a.de) : null)
export const arrivee = (a: Action): Destination | null => (a.vers ? destination(a.vers) : null)
