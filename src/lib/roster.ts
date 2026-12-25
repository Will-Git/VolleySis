import { LEGACY_POSITIONS } from './legacy.ts'
import { POSITIONS, type Player } from './model.ts'

/** Position codes of the club's stat sheet. */
const CODES: Record<string, string> = { S: 'setter', OPP: 'opposite', MB: 'middle', OH: 'outside', L: 'libero' }
const TEAM_NAMES: Record<string, string> = { premiere: 'Première', reserve: 'Réserve' }

type Raw = { number: unknown; name: unknown; position: unknown }

/** Reads the rosters of a VolleySis export, or of a backup of the club's stat sheet. */
export function readRosters(x: unknown): { team: string; players: Player[] }[] {
  const d = x as {
    team?: string
    players?: Raw[]
    // Exports of the first trial versions
    equipe?: string
    joueurs?: { numero: unknown; nom: unknown; poste: unknown }[]
    // Club stat sheet
    rosters?: Record<string, { players?: { num?: unknown; name?: unknown; pos?: unknown }[] }>
  }
  const convert = (l: Raw[]): Player[] =>
    l
      .filter((p) => String(p.number ?? '').trim() !== '' && Number.isInteger(Number(p.number)))
      .map((p) => ({
        id: crypto.randomUUID(),
        number: Number(p.number),
        name: String(p.name ?? '').slice(0, 60),
        position: POSITIONS.find((x) => x.id === p.position)?.id ?? '',
      }))
  const teams = d.rosters
    ? Object.entries(d.rosters).map(([key, r]) => ({
        team: TEAM_NAMES[key] ?? key,
        players: convert((r.players ?? []).map((p) => ({ number: p.num, name: p.name, position: CODES[String(p.pos)] }))),
      }))
    : d.joueurs
      ? [{ team: d.equipe ?? '', players: convert(d.joueurs.map((p) => ({ number: p.numero, name: p.nom, position: LEGACY_POSITIONS[String(p.poste)] }))) }]
      : [{ team: d.team ?? '', players: convert(d.players ?? []) }]
  const filled = teams.filter((e) => e.players.length)
  if (!filled.length) throw new Error('No roster')
  return filled
}
