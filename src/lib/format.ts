import { EVENEMENTS, defGeste, defResultat, type Action, type Joueur, type Match } from './modele.ts'
import { arrivee, depart } from './stats.ts'

type Effectifs = Pick<Match, 'joueurs' | 'joueursAdverses'>

export function temps(s: number): string {
  const n = Math.max(0, Math.floor(s))
  const h = Math.floor(n / 3600)
  const m = Math.floor((n % 3600) / 60)
  const sec = String(n % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export const dateLongue = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
}

export const octets = (n: number) =>
  n < 1e6 ? `${Math.ceil(n / 1e3)} Ko` : n < 1e9 ? `${(n / 1e6).toFixed(1).replace('.', ',')} Mo` : `${(n / 1e9).toFixed(1).replace('.', ',')} Go`

export const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`

export const nomJoueur = (j: Joueur | null | undefined) => (j ? `${j.numero}${j.nom ? ` ${j.nom}` : ''}` : '')

/** Qui a fait l'action. Vide pour un point sans joueuse. */
export function auteur(a: Action, m: Effectifs): string {
  if (a.type !== 'changement' && !defGeste(a.type)) return ''
  if (a.camp === 'nous') return nomJoueur(m.joueurs.find((j) => j.id === a.joueurId))
  return `Adv. ${nomJoueur(m.joueursAdverses.find((j) => j.id === a.joueurId))}`.trim()
}

/** L'effectif ne sert qu'à nommer la joueuse qui sort. */
export function decrire(a: Action, m?: Effectifs): string {
  if (a.type === 'changement') return `entre pour ${nomJoueur(m?.joueurs.find((j) => j.id === a.sortante)) || 'une autre joueuse'}`
  const g = defGeste(a.type)
  if (!g) return EVENEMENTS.find((e) => e.id === a.type)!.libelle
  const [d, v] = [depart(a), arrivee(a)]
  const trajet = d && v ? `, ${d} → ${typeof v === 'number' ? v : v.toLowerCase()}` : ''
  return `${g.libelle} : ${defResultat(a)?.libelle.toLowerCase() ?? '?'}${trajet}${a.zone ? `, zone ${a.zone}` : ''}`
}

export const legende = (a: Action, m: Effectifs) => [auteur(a, m), decrire(a, m)].filter(Boolean).join(', ')

export function nomFichier(a: Action, m: Effectifs): string {
  const s = Math.floor(a.t)
  const quand = `${String(Math.floor(s / 60)).padStart(3, '0')}m${String(s % 60).padStart(2, '0')}`
  return `set${a.set}_${quand}_${legende(a, m)}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .toLowerCase()
}
