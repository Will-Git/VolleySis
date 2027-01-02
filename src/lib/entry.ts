import { EVENTS, SKILLS, hasPath, type MatchEvent, type Player, type Point, type Result, type Side, type Skill } from './model.ts'

/** Entry in progress: number, then skill, then path or zone if needed, then result. */
export interface Draft {
  number: string
  skill: Skill | null
  /** Video time when the entry started. */
  t: number | null
  from?: Point
  to?: Point
  style?: string
  zone?: number
  /** Substitution in progress: `number` goes out, `incoming` is the number typed for the one coming in. */
  incoming?: string
}

export const EMPTY_DRAFT: Draft = { number: '', skill: null, t: null }

export interface Keystroke {
  /** event.key */
  key: string
  /** event.code: needed for digits on an AZERTY keyboard. */
  code: string
}

export interface SkillEntry {
  type: Skill
  /** Missing when an opponent's number cannot be read. */
  number: number | null
  result: Result
  from?: Point
  to?: Point
  style?: string
  zone?: number
}
export type ActionEntry = SkillEntry | { type: MatchEvent } | { type: 'substitution'; incoming: number; outgoing: number }

export type Effect =
  | { kind: 'draft'; draft: Draft }
  | { kind: 'action'; action: ActionEntry; t: number }
  | { kind: 'error'; message: string; params?: Record<string, string | number> }

const digitOf = (code: string) => /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1]
const error = (message: string, params?: Record<string, string | number>): Effect => ({ kind: 'error', message, params })

/** Ends the entry with a result. */
export function finish(d: Draft, result: Result, t: number): Effect {
  const { number, skill, t: start, ...details } = d
  if (!skill) return error('Choose a skill first.')
  return {
    kind: 'action',
    t: start ?? t,
    action: { ...details, type: skill, number: number ? Number(number) : null, result },
  }
}

export function chooseSkill(d: Draft, skill: Skill, t: number, players: Player[], side: Side): Effect {
  // The number is required for our team, optional for the opponent.
  if (side === 'us' && !players.some((p) => String(p.number) === d.number)) return error('Type the player’s number first.')
  // A serve mistaken for an attack, or the other way round, keeps its path.
  const path = hasPath(skill) && d.from ? { from: d.from, to: d.to } : {}
  return { kind: 'draft', draft: { number: d.number, skill, t: d.t ?? t, ...path } }
}

/** Starts a substitution: the number already typed is the player going out. */
export function startSubstitution(d: Draft, t: number, players: Player[]): Effect {
  if (!players.some((p) => String(p.number) === d.number)) return error('First type the number of the player going out.')
  return { kind: 'draft', draft: { number: d.number, skill: null, t: d.t ?? t, incoming: '' } }
}
export const bringIn = (d: Draft, incoming: number, t: number): Effect => ({
  kind: 'action',
  t: d.t ?? t,
  action: { type: 'substitution', incoming, outgoing: Number(d.number) },
})

function typeIncoming(d: Draft, key: string, digit: string | undefined, t: number, players: Player[], bench: Player[]): Effect | null {
  // Without a lineup, anyone else can come in.
  const candidates = (bench.length ? bench : players).map((p) => String(p.number)).filter((x) => x !== d.number)
  if (key === 'enter') return candidates.includes(d.incoming!) ? bringIn(d, Number(d.incoming), t) : error('Type the number of the player coming in.')
  if (!digit) return null
  const typed = [d.incoming + digit, digit].find((x) => candidates.some((c) => c.startsWith(x)))
  if (typed === undefined) return error('No player with number {number}.', { number: d.incoming + digit })
  // The substitution is recorded by itself once the number can only be this one.
  if (candidates.filter((c) => c.startsWith(typed)).length === 1 && candidates.includes(typed)) return bringIn(d, Number(typed), t)
  return { kind: 'draft', draft: { ...d, incoming: typed } }
}

/** Interprets a key. Returns null when it does not concern the entry. Points can only be added when the score is followed. Players on the bench can only come in through a substitution. */
export function pressKey(d: Draft, k: Keystroke, t: number, players: Player[], side: Side, bench: Player[] = [], withScore = true): Effect | null {
  const key = k.key.toLowerCase()
  const digit = digitOf(k.code)

  if (key === 'escape') return { kind: 'draft', draft: EMPTY_DRAFT }
  if (d.incoming !== undefined && (digit || key === 'enter')) return typeIncoming(d, key, digit, t, players, bench)

  if (d.skill) {
    const { results } = SKILLS.find((s) => s.id === d.skill)!
    // The symbol comes before the digit: "-" shares the key of 6 on an AZERTY keyboard.
    const result = results.find((x) => x.code === k.key) ?? (digit ? results[Number(digit) - 1] : undefined)
    if (result) return finish(d, result.code, t)
    if (digit) return error('Choose a result between 1 and {max}.', { max: results.length })
  } else if (digit) {
    // An impossible number restarts from the last digit: no need to erase.
    const possible = (x: string) =>
      side === 'them' ? x.length <= 2 : players.some((p) => String(p.number).startsWith(x))
    const number = [d.number + digit, digit].find(possible)
    const wanted = d.number + digit
    if (!possible(wanted) && bench.some((p) => String(p.number) === wanted)) return error('Number {number} is on the bench. Make a substitution first.', { number: wanted })
    if (number === undefined) return error(bench.length ? 'No player on the court with number {number}.' : 'No player with number {number}.', { number: wanted })
    return { kind: 'draft', draft: { ...d, number, t: d.t ?? t } }
  }

  const skill = SKILLS.find((s) => s.key === key)
  if (skill) return chooseSkill(d, skill.id, t, players, side)
  if (key === 'c' && side === 'us') return startSubstitution(d, t, players)
  const event = withScore && EVENTS.find((e) => e.key === key)
  if (event) return { kind: 'action', t: d.t ?? t, action: { type: event.id } }
  return null
}

/** Depth of the area where a first click starts a serve, in metres from the opponent's end line. */
export const SERVE_DEPTH = 2.5

/**
 * Adds a point on the court: first the start, then the end. A third click starts over.
 * When no skill is chosen, the start gives it: a serve from the back of the court, otherwise an attack.
 */
export function pointAt(d: Draft, p: Point, t: number): Draft {
  const skill = d.skill && hasPath(d.skill) ? d.skill : p[1] < SERVE_DEPTH ? 'serve' : 'attack'
  const started = { ...d, skill, t: d.t ?? t }
  return d.from && !d.to ? { ...started, to: p } : { ...started, from: p, to: undefined }
}
