import { formatNumber } from '../i18n/index.ts'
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

const TITLES: Record<Skill, string> = {
  serve: 'Success',
  reception: 'Avg. /3',
  setting: 'Success',
  attack: 'Success',
  block: 'Success',
  dig: 'Success',
}
export const indicatorTitle = (s: Skill) => TITLES[s]

// At the first figure and above the result is good, below the second it needs work.
const RATE_THRESHOLDS = [75, 50]
const RECEPTION_THRESHOLDS = [2, 1.5]

const POSITIVE: Result[] = ['+', '++', 'B+', 'H+']
const NEGATIVE: Result[] = ['-', 'X', 'B-', 'H-']

/**
 * Success rate in percent, or null when nothing counts. `+` and `++` weigh the same, `-` counts against,
 * and `0` is left out. This is the only place where the rate is computed.
 */
export function successRate(actions: Action[]): number | null {
  const positive = withResult(actions, ...POSITIVE).length
  const negative = withResult(actions, ...NEGATIVE).length
  return positive + negative ? Math.round((positive / (positive + negative)) * 100) : null
}

export function indicator(skill: Skill, actions: Action[]): Indicator {
  if (!actions.length) return { text: '', verdict: '' }
  const verdict = (v: number, [good, weak]: number[]): Indicator['verdict'] => (v >= good ? 'good' : v < weak ? 'weak' : '')

  if (skill === 'reception') {
    const n = (code: Result) => withResult(actions, code).length
    const average = (n('0') + 2 * n('+') + 3 * n('++')) / actions.length
    return { text: formatNumber(average, 1), verdict: verdict(average, RECEPTION_THRESHOLDS) }
  }
  const rate = successRate(actions)
  return rate === null ? { text: '–', verdict: '' } : { text: `${rate} %`, verdict: verdict(rate, RATE_THRESHOLDS) }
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
