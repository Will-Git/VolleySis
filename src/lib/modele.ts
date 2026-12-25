// Modèle de données, partagé entre le navigateur et le serveur.

export type Geste = 'service' | 'reception' | 'passe' | 'attaque' | 'bloc' | 'defense'
/** Points sans joueur identifié : faute adverse (pour nous) ou point adverse (contre nous). */
export type Evenement = 'faute_adverse' | 'point_adverse'
/** Notes de la feuille de match du club : « M » pour une passe en manchette, « P » pour une passe haute. */
export type Resultat = '-' | '0' | '+' | '++' | 'X' | 'M-' | 'M+' | 'P-' | 'P+'
/** Position sur le terrain, en mètres. Voir `terrain.ts` pour le repère. */
export type Position = [x: number, y: number]
export type Camp = 'nous' | 'eux'

export interface Joueur {
  id: string
  numero: number
  nom: string
  poste: string
}

export interface Action {
  id: string
  /** Moment dans la vidéo, en secondes. */
  t: number
  set: number
  type: Geste | Evenement
  /** Équipe qui joue le ballon. */
  camp: Camp
  joueurId: string | null
  resultat: Resultat | null
  /** Trajectoire d'un service ou d'une attaque. */
  de?: Position
  vers?: Position
  maniere?: string
  /** Zone servie par la passeuse, de 1 à 6. */
  zone?: number
  /** Corrige l'attribution automatique du point. */
  pointForce?: Camp | 'aucun'
  /** Retenue pour l'export et le partage. */
  extrait?: boolean
}

export interface Reglages {
  pointsSet: number
  pointsDernierSet: number
  setsMax: number
  /** Secondes gardées avant et après le moment noté. */
  avant: number
  apres: number
}

export interface Match {
  id: string
  version: number
  modifieLe: string
  date: string
  equipe: string
  adversaire: string
  joueurs: Joueur[]
  joueursAdverses: Joueur[]
  actions: Action[]
  reglages: Reglages
  video: { nom: string; taille: number } | null
}

export type ResumeMatch = Pick<Match, 'id' | 'date' | 'equipe' | 'adversaire' | 'modifieLe'> & {
  sets: ScoreFinal[]
  nbActions: number
}

export interface Score {
  set: number
  nous: number
  eux: number
}
export type ScoreFinal = Score & { fini: boolean }

/** Ce que voit une personne qui ouvre un lien de partage. */
export interface AnalysePartagee {
  date: string
  equipe: string
  adversaire: string
  joueurs: Joueur[]
  joueursAdverses: Joueur[]
  /** Score calculé sur le match entier, même si une seule équipe est partagée. */
  sets: ScoreFinal[]
  avecEquipe: boolean
  avecAdversaire: boolean
  actions: Action[]
  /** Identifiants des actions dont l'extrait est disponible. */
  extraits: string[]
}

export interface Partage {
  id: string
  matchId: string
  creeLe: string
  avecExtraits: boolean
  avecNoms: boolean
  avecEquipe: boolean
  avecAdversaire: boolean
  nbExtraits: number
  octets: number
  extraitsExpirentLe: string | null
  pret: boolean
  /** Visible depuis le lien de l'équipe, et non par son propre lien. */
  pourEquipe: boolean
  /** Version du match au moment du partage, pour savoir s'il a changé depuis. */
  versionMatch: number
}

/** Adresse unique donnée aux joueuses : elle regroupe les matchs publiés d'une équipe. */
export interface LienEquipe {
  id: string
  equipe: string
  creeLe: string
  /** Code demandé à l'ouverture. Vide : le lien suffit. */
  code: string
}

/** Ce que voit une joueuse qui ouvre le lien de son équipe. */
export interface EquipePartagee {
  equipe: string
  matchs: Pick<ResumeMatch, 'id' | 'date' | 'adversaire' | 'sets'>[]
}

export interface CompteResume {
  id: string
  identifiant: string
  admin: boolean
  creeLe: string
}

export const REGLAGES_DEFAUT: Reglages = {
  pointsSet: 25,
  pointsDernierSet: 15,
  setsMax: 5,
  avant: 4,
  apres: 4,
}

export const POSTES = ['Passeuse', 'Opposite', 'Centrale', 'Ailière', 'Libéro']

export interface DefResultat {
  code: Resultat
  libelle: string
  point: Camp | null
}

export interface DefGeste {
  id: Geste
  libelle: string
  touche: string
  resultats: DefResultat[]
}

const r = (code: Resultat, libelle: string, point: Camp | null = null): DefResultat => ({ code, libelle, point })

// Le point est attribué du côté de l'équipe qui joue : « nous » se lit « l'équipe qui fait l'action ».
export const GESTES: DefGeste[] = [
  {
    id: 'service',
    libelle: 'Service',
    touche: 's',
    resultats: [r('-', 'Faute directe', 'eux'), r('0', 'Facile'), r('+', 'Mise en difficulté'), r('++', 'Ace', 'nous')],
  },
  {
    id: 'reception',
    libelle: 'Réception',
    touche: 'r',
    resultats: [r('-', 'Point perdu', 'eux'), r('0', 'Ballon rendu'), r('+', 'Correcte'), r('++', 'Parfaite')],
  },
  {
    id: 'passe',
    libelle: 'Passe',
    touche: 'p',
    resultats: [r('M-', 'Manchette ratée'), r('M+', 'Manchette réussie'), r('P-', 'Passe ratée'), r('P+', 'Passe réussie')],
  },
  {
    id: 'attaque',
    libelle: 'Attaque',
    touche: 'a',
    resultats: [r('-', 'Faute directe', 'eux'), r('0', 'Ballon rendu'), r('+', 'Mise en difficulté'), r('++', 'Point', 'nous')],
  },
  {
    id: 'bloc',
    libelle: 'Bloc',
    touche: 'b',
    resultats: [r('X', 'En retard'), r('-', 'Pas en place'), r('+', 'Bloc'), r('++', 'Kill bloc', 'nous')],
  },
  {
    id: 'defense',
    libelle: 'Défense',
    touche: 'd',
    resultats: [r('-', 'Ratée', 'eux'), r('0', 'Ballon rendu'), r('+', 'Ballon gardé')],
  },
]

export const MANIERES: Partial<Record<Geste, string[]>> = {
  service: ['Flottant', 'Flottant sauté', 'Smashé'],
  attaque: ['Forte', 'Placée', 'Feinte', 'Block-out'],
}
/** Gestes dont on note le départ et l'arrivée. */
export const avecTrajectoire = (type: Action['type']) => type === 'service' || type === 'attaque'

export const EVENEMENTS: { id: Evenement; libelle: string; touche: string; point: Camp }[] = [
  { id: 'faute_adverse', libelle: 'Faute adverse', touche: 'f', point: 'nous' },
  { id: 'point_adverse', libelle: 'Point adverse', touche: 'v', point: 'eux' },
]

export const defGeste = (type: Action['type']) => GESTES.find((g) => g.id === type)
export const defResultat = (a: Pick<Action, 'type' | 'resultat'>) =>
  defGeste(a.type)?.resultats.find((x) => x.code === a.resultat)

const inverse = { nous: 'eux', eux: 'nous' } as const

export function pointDe(a: Action): Camp | null {
  if (a.pointForce) return a.pointForce === 'aucun' ? null : a.pointForce
  const ev = EVENEMENTS.find((e) => e.id === a.type)
  if (ev) return ev.point
  const p = defResultat(a)?.point ?? null
  return p && a.camp === 'eux' ? inverse[p] : p
}

export const chrono = (actions: Action[]) => [...actions].sort((a, b) => a.t - b.t)

/** Durée pendant laquelle deux actions qui donnent un point décrivent le même échange. */
const MEME_ECHANGE = 8

/**
 * Point apporté par chaque action, sans compter deux fois le même échange : une attaque adverse gagnante
 * et notre défense ratée ne font qu'un point. Un service ouvre toujours un nouvel échange.
 */
export function pointsMarques(actions: Action[]): Map<string, Camp> {
  const points = new Map<string, Camp>()
  let dernier = -Infinity
  for (const a of chrono(actions)) {
    if (a.type === 'service') dernier = -Infinity
    const p = pointDe(a)
    if (!p || a.t - dernier <= MEME_ECHANGE) continue
    points.set(a.id, p)
    dernier = a.t
  }
  return points
}

export function scores(actions: Action[]): Score[] {
  const points = pointsMarques(actions)
  const parSet = new Map<number, Score>()
  for (const a of actions) {
    const s = parSet.get(a.set) ?? { set: a.set, nous: 0, eux: 0 }
    const p = points.get(a.id)
    if (p) s[p]++
    parSet.set(a.set, s)
  }
  return [...parSet.values()].sort((a, b) => a.set - b.set)
}

export function setTermine(s: Score, reglages: Reglages): boolean {
  const cible = s.set === reglages.setsMax ? reglages.pointsDernierSet : reglages.pointsSet
  return Math.max(s.nous, s.eux) >= cible && Math.abs(s.nous - s.eux) >= 2
}

/** Set dans lequel ranger une action notée au moment `t`. */
export function setPour(t: number, actions: Action[], reglages: Reglages): number {
  const avant = chrono(actions).filter((a) => a.t <= t)
  const derniere = avant.at(-1)
  if (!derniere) return chrono(actions)[0]?.set ?? 1
  const score = scores(avant).find((s) => s.set === derniere.set)!
  return setTermine(score, reglages) ? Math.min(derniere.set + 1, reglages.setsMax) : derniere.set
}

/** Change le set d'une action, et celui des suivantes qui étaient dans le même set. */
export function changerSet(actions: Action[], id: string, set: number): Action[] {
  const cible = actions.find((a) => a.id === id)
  if (!cible) return actions
  return actions.map((a) => (a.id === id || (a.set === cible.set && a.t > cible.t) ? { ...a, set } : a))
}

export const passage = (a: Action, { avant, apres }: Reglages, duree = Infinity) => ({
  debut: Math.max(0, a.t - avant),
  fin: Math.min(duree, a.t + apres),
})

export const scoresFinaux = (m: Match): ScoreFinal[] =>
  scores(m.actions).map((s) => ({ ...s, fini: setTermine(s, m.reglages) }))

/** Sets gagnés de chaque côté, par exemple « 3–1 ». Vide tant qu'aucun set n'est terminé. */
export function setsGagnes(sets: ScoreFinal[]): string {
  const finis = sets.filter((s) => s.fini)
  const nous = finis.filter((s) => s.nous > s.eux).length
  return finis.length ? `${nous}–${finis.length - nous}` : ''
}

export const memeEquipe = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const resumer = (m: Match): ResumeMatch => ({
  id: m.id,
  date: m.date,
  equipe: m.equipe,
  adversaire: m.adversaire,
  modifieLe: m.modifieLe,
  sets: scoresFinaux(m),
  nbActions: m.actions.length,
})

/** Vérifie un match reçu d'un fichier ou du réseau. Lève une erreur lisible sinon. */
export function validerMatch(x: unknown): Match {
  const refuser = (quoi: string): never => {
    throw new Error(`Ce fichier n'est pas un match Volleysis valide (${quoi}).`)
  }
  const objet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const texte = (v: unknown, max = 200) => typeof v === 'string' && v.length <= max
  const nombre = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const idValide = (v: unknown) => typeof v === 'string' && /^[\w-]{4,64}$/.test(v)

  if (!objet(x)) return refuser('contenu')
  if (!idValide(x.id)) refuser('identifiant')
  if (!texte(x.date, 10) || !texte(x.equipe) || !texte(x.adversaire)) refuser('en-tête')
  if (!nombre(x.version, 0, 1e9)) refuser('version')
  const g = x.reglages
  if (
    !objet(g) ||
    !nombre(g.pointsSet, 1, 99) ||
    !nombre(g.pointsDernierSet, 1, 99) ||
    !nombre(g.setsMax, 1, 9) ||
    !nombre(g.avant, 0, 60) ||
    !nombre(g.apres, 0, 60)
  )
    refuser('réglages')
  if (x.video !== null && !(objet(x.video) && texte(x.video.nom, 500) && nombre(x.video.taille, 0, 1e15)))
    refuser('vidéo')
  const effectif = (l: unknown) => {
    const ids = new Set<unknown>([null])
    if (!Array.isArray(l) || l.length > 60) return refuser('effectif')
    for (const j of l) {
      if (!objet(j) || !idValide(j.id) || !nombre(j.numero, 0, 999) || !texte(j.nom) || !texte(j.poste)) refuser('joueuse')
      ids.add(j.id)
    }
    return ids
  }
  const ids = { nous: effectif(x.joueurs), eux: effectif(x.joueursAdverses) }
  const position = (v: unknown) =>
    v === undefined || (Array.isArray(v) && v.length === 2 && v.every((n) => nombre(n, -10, 30)))
  if (!Array.isArray(x.actions) || x.actions.length > 20_000) return refuser('actions')
  for (const a of x.actions) {
    if (!objet(a) || !idValide(a.id) || !nombre(a.t, 0, 1e6) || !nombre(a.set, 1, 9)) return refuser('action')
    if (a.camp !== 'nous' && a.camp !== 'eux') return refuser('camp')
    if (!position(a.de) || !position(a.vers)) return refuser('trajectoire')
    if (a.zone !== undefined && !nombre(a.zone, 1, 6)) return refuser('zone')
    if (a.maniere !== undefined && !texte(a.maniere, 40)) return refuser('action')
    const geste = GESTES.find((d) => d.id === a.type)
    const correct = geste
      ? ids[a.camp].has(a.joueurId) && geste.resultats.some((d) => d.code === a.resultat)
      : EVENEMENTS.some((e) => e.id === a.type)
    if (!correct) refuser('action')
    if (a.pointForce !== undefined && !['nous', 'eux', 'aucun'].includes(a.pointForce as string)) refuser('point')
  }
  return x as unknown as Match
}

export interface ContenuPartage {
  avecNoms: boolean
  avecEquipe: boolean
  avecAdversaire: boolean
}

/** Prépare la version publique d'un match : ni nom de fichier, ni réglages, et seulement ce qui est choisi. */
export function preparerPartage(m: Match, c: ContenuPartage): Omit<AnalysePartagee, 'extraits'> {
  const effectif = (l: Joueur[]) => l.map((j) => ({ ...j, nom: c.avecNoms ? j.nom : '' }))
  return {
    date: m.date,
    equipe: m.equipe,
    adversaire: m.adversaire,
    joueurs: c.avecEquipe ? effectif(m.joueurs) : [],
    joueursAdverses: c.avecAdversaire ? effectif(m.joueursAdverses) : [],
    sets: scoresFinaux(m),
    avecEquipe: c.avecEquipe,
    avecAdversaire: c.avecAdversaire,
    actions: chrono(m.actions)
      .filter((a) => (a.camp === 'nous' ? c.avecEquipe : c.avecAdversaire))
      .map(({ extrait: _, ...a }) => a),
  }
}
