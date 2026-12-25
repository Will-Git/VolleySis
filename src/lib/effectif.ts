import { POSTES, type Joueur } from './modele.ts'

const CODES: Record<string, string> = { S: 'Passeuse', OPP: 'Opposite', MB: 'Centrale', OH: 'Ailière', L: 'Libéro' }
const NOMS: Record<string, string> = { premiere: 'Première', reserve: 'Réserve' }

/** Lit les effectifs d'un export VolleySis, ou d'une sauvegarde de la feuille de statistiques du club. */
export function lireEffectifs(x: unknown): { equipe: string; joueurs: Joueur[] }[] {
  const d = x as {
    equipe?: string
    joueurs?: Joueur[]
    rosters?: Record<string, { players?: { num?: unknown; name?: unknown; pos?: unknown }[] }>
  }
  const convertir = (l: { numero: unknown; nom: unknown; poste: unknown }[]): Joueur[] =>
    l
      .filter((j) => String(j.numero ?? '').trim() !== '' && Number.isInteger(Number(j.numero)))
      .map((j) => ({
        id: crypto.randomUUID(),
        numero: Number(j.numero),
        nom: String(j.nom ?? '').slice(0, 60),
        poste: POSTES.includes(String(j.poste)) ? String(j.poste) : '',
      }))
  const equipes = d.rosters
    ? Object.entries(d.rosters).map(([cle, r]) => ({
        equipe: NOMS[cle] ?? cle,
        joueurs: convertir((r.players ?? []).map((p) => ({ numero: p.num, nom: p.name, poste: CODES[String(p.pos)] }))),
      }))
    : [{ equipe: d.equipe ?? '', joueurs: convertir(d.joueurs ?? []) }]
  const pleines = equipes.filter((e) => e.joueurs.length)
  if (!pleines.length) throw new Error('Aucun effectif')
  return pleines
}
