import { EVENEMENTS, GESTES, type Camp, type Evenement, type Geste, type Joueur, type Position, type Resultat } from './modele.ts'

/** Saisie en cours : numéro, puis geste, puis trajectoire ou zone si besoin, puis résultat. */
export interface Brouillon {
  numero: string
  geste: Geste | null
  /** Moment de la vidéo au début de la saisie. */
  t: number | null
  de?: Position
  vers?: Position
  maniere?: string
  zone?: number
}

export const BROUILLON_VIDE: Brouillon = { numero: '', geste: null, t: null }

export interface Frappe {
  /** event.key */
  key: string
  /** event.code : indispensable pour les chiffres sur un clavier AZERTY. */
  code: string
}

export interface GesteSaisi {
  type: Geste
  /** Absent si le numéro d'une adversaire n'est pas lisible. */
  numero: number | null
  resultat: Resultat
  de?: Position
  vers?: Position
  maniere?: string
  zone?: number
}
export type ActionSaisie = GesteSaisi | { type: Evenement }

export type Effet =
  | { genre: 'brouillon'; brouillon: Brouillon }
  | { genre: 'action'; action: ActionSaisie; t: number }
  | { genre: 'erreur'; message: string }

const chiffre = (code: string) => /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1]
const erreur = (message: string): Effet => ({ genre: 'erreur', message })

/** Termine la saisie avec un résultat. */
export function conclure(b: Brouillon, resultat: Resultat, t: number): Effet {
  const { numero, geste, t: debut, ...details } = b
  if (!geste) return erreur('Choisis d’abord un geste.')
  return {
    genre: 'action',
    t: debut ?? t,
    action: { ...details, type: geste, numero: numero ? Number(numero) : null, resultat },
  }
}

export function choisirGeste(b: Brouillon, geste: Geste, t: number, joueurs: Joueur[], camp: Camp): Effet {
  // Le numéro est obligatoire pour notre équipe, facultatif pour l'adversaire.
  if (camp === 'nous' && !joueurs.some((j) => String(j.numero) === b.numero))
    return erreur('Tape d’abord le numéro de la joueuse.')
  return { genre: 'brouillon', brouillon: { numero: b.numero, geste, t: b.t ?? t } }
}

/** Interprète une touche. Renvoie null si elle ne concerne pas la saisie. */
export function frapper(b: Brouillon, f: Frappe, t: number, joueurs: Joueur[], camp: Camp): Effet | null {
  const touche = f.key.toLowerCase()
  const n = chiffre(f.code)

  if (touche === 'escape') return { genre: 'brouillon', brouillon: BROUILLON_VIDE }

  if (b.geste) {
    const { resultats } = GESTES.find((g) => g.id === b.geste)!
    // Le symbole passe avant le chiffre : « - » partage la touche du 6 sur un clavier AZERTY.
    const res = resultats.find((x) => x.code === f.key) ?? (n ? resultats[Number(n) - 1] : undefined)
    if (res) return conclure(b, res.code, t)
    if (n) return erreur(`Choisis un résultat entre 1 et ${resultats.length}.`)
  } else if (n) {
    // Un numéro impossible repart du dernier chiffre tapé : on corrige sans effacer.
    const possible = (x: string) =>
      camp === 'eux' ? x.length <= 2 : joueurs.some((j) => String(j.numero).startsWith(x))
    const numero = [b.numero + n, n].find(possible)
    if (numero === undefined) return erreur(`Aucune joueuse avec le numéro ${b.numero + n}.`)
    return { genre: 'brouillon', brouillon: { ...b, numero, t: b.t ?? t } }
  }

  const geste = GESTES.find((g) => g.touche === touche)
  if (geste) return choisirGeste(b, geste.id, t, joueurs, camp)
  const ev = EVENEMENTS.find((e) => e.touche === touche)
  if (ev) return { genre: 'action', t: b.t ?? t, action: { type: ev.id } }
  return null
}

/** Ajoute un point sur le terrain : d'abord le départ, puis l'arrivée. Un troisième clic recommence. */
export function pointer(b: Brouillon, p: Position): Brouillon {
  return b.de && !b.vers ? { ...b, vers: p } : { ...b, de: p, vers: undefined }
}
