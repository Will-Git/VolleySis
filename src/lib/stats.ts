import { destination, zoneOf, type Destination } from './court.ts'
import { SKILLS, type Action, type Player, type Result, type Side, type Skill } from './model.ts'

export type BySkill = Record<Skill, Action[]>
export interface StatLine {
  player: Player | null
  skills: BySkill
}

function line(player: Player | null, actions: Action[]): StatLine {
  const skills = Object.fromEntries(SKILLS.map((s) => [s.id, actions.filter((a) => a.type === s.id)])) as BySkill
  return { player, skills }
}

/** One line per player who played, and the team total. Actions without a number only count in the total. */
export function statistics(players: Player[], actions: Action[], side: Side) {
  const theirs = actions.filter((a) => a.side === side && SKILLS.some((s) => s.id === a.type))
  return {
    lines: players.map((p) => line(p, theirs.filter((a) => a.playerId === p.id))).filter((l) => SKILLS.some((s) => l.skills[s.id].length)),
    total: line(null, theirs),
  }
}

export const withResult = (actions: Action[], ...codes: Result[]) =>
  actions.filter((a) => a.result !== null && codes.includes(a.result))

export interface Indicator {
  text: string
  verdict: 'good' | 'weak' | ''
}

// At the first figure and above the result is good, below the second it needs work.
const [GOOD, WEAK] = [50, 0]

const POSITIVE: Result[] = ['+', '++', 'B+', 'H+']
const NEGATIVE: Result[] = ['-', 'X', 'B-', 'H-']

/**
 * Efficiency, from -100 to 100, or null when nothing counts. `+` and `++` weigh the same, `-` is subtracted,
 * and `0` is left out: above zero, a player does more good than harm. This is the only place where it is computed.
 */
export function efficiency(actions: Action[]): number | null {
  const positive = withResult(actions, ...POSITIVE).length
  const negative = withResult(actions, ...NEGATIVE).length
  return positive + negative ? Math.round(((positive - negative) / (positive + negative)) * 100) : null
}

export function indicator(actions: Action[]): Indicator {
  if (!actions.length) return { text: '', verdict: '' }
  const e = efficiency(actions)
  if (e === null) return { text: '–', verdict: '' }
  return {
    text: `${e > 0 ? '+' : e < 0 ? '−' : ''}${Math.abs(e)} %`,
    verdict: e >= GOOD ? 'good' : e < WEAK ? 'weak' : '',
  }
}

/** Groups actions, from the most to the least frequent. */
export function groupBy<K extends string | number>(actions: Action[], keyOf: (a: Action) => K | null) {
  const groups = new Map<K, Action[]>()
  for (const a of actions) {
    const key = keyOf(a)
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), a])
  }
  return [...groups].map(([key, actions]) => ({ key, actions })).sort((a, b) => b.actions.length - a.actions.length)
}

export const startZone = (a: Action) => (a.from ? zoneOf(a.from) : null)
export const endZone = (a: Action): Destination | null => (a.to ? destination(a.to) : null)
