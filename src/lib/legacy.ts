// Converts the matches of earlier versions, on opening or import.
import { DEFAULT_SETTINGS, EVENTS, chrono, type Action, type Match, type Player, type Point, type Result, type Side } from './model.ts'

/** Id given to the only video of the very first matches. */
export const FIRST_VIDEO = 'video-1'

interface LegacyPlayer { id: string; numero: number; nom: string; poste: string }
interface LegacyAction {
  id: string; t: number; video?: number; set: number; type: string; camp: string; joueurId: string | null; resultat: string | null
  de?: Point; vers?: Point; maniere?: string; zone?: number; sortante?: string; pointForce?: string; extrait?: boolean
}
interface LegacyMatch {
  id: string; version: number; modifieLe: string; date: string; equipe: string; adversaire: string
  joueurs: LegacyPlayer[]; joueursAdverses: LegacyPlayer[]; actions: LegacyAction[]
  reglages: { pointsSet: number; pointsDernierSet: number; setsMax: number; avant: number; apres: number }
  /** First version only. */
  video?: { nom: string; taille: number } | null
  videos?: { id: string; nom: string; taille: number; set: number }[]
  compositions?: Record<string, string[]>
}

const VALUES: Record<string, string> = {
  service: 'serve', reception: 'reception', passe: 'setting', attaque: 'attack', bloc: 'block', defense: 'dig',
  faute_adverse: 'opponent_error', point_adverse: 'opponent_point', changement: 'substitution',
  nous: 'us', eux: 'them', aucun: 'none',
  'M-': 'B-', 'M+': 'B+', 'P-': 'H-', 'P+': 'H+',
  Flottant: 'float', 'Flottant sauté': 'jump_float', Smashé: 'jump',
  Forte: 'hard', Placée: 'placed', Feinte: 'tip', 'Block-out': 'block_out',
}
/** Also used by the roster import. */
export const LEGACY_POSITIONS: Record<string, string> = {
  Passeuse: 'setter', Opposite: 'opposite', Centrale: 'middle', Ailière: 'outside', Libéro: 'libero',
}
const convert = <T,>(x: string) => (VALUES[x] ?? x) as T
/** Leaves out missing values, as JSON does. */
const compact = <T extends object>(x: T) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined)) as T

const player = (p: LegacyPlayer): Player => ({ id: p.id, number: p.numero, name: p.nom, position: LEGACY_POSITIONS[p.poste] ?? '' })
const action = (a: LegacyAction): Action => compact({
  id: a.id,
  t: a.t,
  video: a.video,
  set: a.set,
  type: convert<Action['type']>(a.type),
  side: convert<Action['side']>(a.camp),
  playerId: a.joueurId,
  result: a.resultat === null ? null : convert<Result>(a.resultat),
  from: a.de,
  to: a.vers,
  style: a.maniere && convert<string>(a.maniere),
  zone: a.zone,
  outId: a.sortante,
  forcedPoint: a.pointForce ? convert<NonNullable<Action['forcedPoint']>>(a.pointForce) : undefined,
  clip: a.extrait,
})

const other = { us: 'them', them: 'us' } as const
/** Two actions giving a point within this many seconds described the same rally. */
const SAME_RALLY = 8

/** Point an action used to give by its result. */
function resultPoint(a: Action): Side | null {
  if (a.forcedPoint) return a.forcedPoint === 'none' ? null : a.forcedPoint
  const event = EVENTS.find((e) => e.id === a.type)
  if (event) return event.point
  if (a.result === '++' && ['serve', 'attack', 'block'].includes(a.type)) return a.side
  if (a.result === '-' && ['serve', 'reception', 'attack', 'dig'].includes(a.type)) return other[a.side]
  return null
}

/** Points used to follow from the results of both teams. Each one is now written on its action: the score stays the same, and can be corrected. */
export function writePoints(actions: Action[]): Action[] {
  const points = new Map<string, Side>()
  let last: Action | null = null
  for (const a of chrono(actions)) {
    if (a.type === 'serve') last = null
    const p = resultPoint(a)
    if (!p || (last && (last.video ?? 0) === (a.video ?? 0) && a.t - last.t <= SAME_RALLY)) continue
    points.set(a.id, p)
    last = a
  }
  return actions.map((a) => {
    const { forcedPoint: _, ...rest } = a
    const p = points.get(a.id)
    const event = EVENTS.find((e) => e.id === a.type)
    if (p === event?.point) return rest
    return { ...rest, forcedPoint: p ?? 'none' }
  })
}

/** Brings a stored match to the current format. A current match is returned as is. */
export function upgradeMatch(x: unknown): Match {
  const m = renameFields(x)
  if (typeof m !== 'object' || m === null || 'withScore' in m || !Array.isArray((m as Match).actions)) return m
  // Rotations need the points: the score only stays on screen for the matches that use them.
  return { ...(m as Match), actions: writePoints((m as Match).actions), withScore: Object.keys((m as Match).rotations ?? {}).length > 0 }
}

/** The first trial versions used French field names. */
function renameFields(x: unknown): Match {
  if (typeof x !== 'object' || x === null || !('joueurs' in x)) return x as Match
  const m = x as LegacyMatch
  const s = m.reglages
  // 4 s and 4 s were the default durations of the first version.
  const oldDefault = !m.videos && s.avant === 4 && s.apres === 4
  return compact<Omit<Match, 'withScore'>>({
    id: m.id,
    version: m.version,
    updatedAt: m.modifieLe,
    date: m.date,
    team: m.equipe,
    opponent: m.adversaire,
    players: m.joueurs.map(player),
    opponentPlayers: m.joueursAdverses.map(player),
    actions: m.actions.map(action),
    settings: {
      setPoints: s.pointsSet,
      lastSetPoints: s.pointsDernierSet,
      maxSets: s.setsMax,
      before: oldDefault ? DEFAULT_SETTINGS.before : s.avant,
      after: oldDefault ? DEFAULT_SETTINGS.after : s.apres,
    },
    videos: m.videos?.map((v) => ({ id: v.id, name: v.nom, size: v.taille, set: v.set }))
      ?? (m.video ? [{ id: FIRST_VIDEO, name: m.video.nom, size: m.video.taille, set: 1 }] : []),
    lineups: m.compositions,
  }) as Match
}
