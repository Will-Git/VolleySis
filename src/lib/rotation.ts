// Follows the rotations of both teams through a set. Nothing is recorded for that: only the starting positions are given.

import { chrono, compare, countedPoints, type Action, type Match, type Moment, type SetStart, type Side } from './model.ts'

const other = { us: 'them', them: 'us' } as const

/** Who serves and who stands where. A rotation is named after the position of the setter, from 1 to 6. */
export interface Formation {
  serving: Side | null
  /** Our players in positions 1 to 6. */
  six: string[] | null
  us: number | null
  them: number | null
}

export interface Step {
  action: Action
  /** While the action is played. */
  during: Formation
  after: Formation
  /** Side winning the rally with this action. */
  point: Side | null
}

export interface Rally {
  set: number
  /** Action giving the point. */
  action: Action
  winner: Side
  formation: Formation
}

/** The setter naming our rotations: the one chosen, otherwise the first one in the six. */
export function setterOf(m: Pick<Match, 'players'>, start: Pick<SetStart, 'us' | 'setter'>): string | null {
  if (start.setter && start.us?.includes(start.setter)) return start.setter
  return start.us?.find((id) => m.players.find((p) => p.id === id)?.position === 'setter') ?? null
}

/** One rotation: the player in position 2 moves to 1 and serves. */
const turnSix = <T>(six: T[]): T[] => [...six.slice(1), six[0]]
export const turnPosition = (p: number) => (p === 1 ? 6 : p - 1)
const turn = (f: Formation, side: Side): Formation =>
  side === 'us'
    ? { ...f, six: f.six && turnSix(f.six), us: f.us && turnPosition(f.us) }
    : { ...f, them: f.them && turnPosition(f.them) }

function startOf(m: Match, set: number): Formation {
  // Without the points, nothing tells when a team turns.
  const start = m.withScore ? m.rotations?.[set] : undefined
  const setter = start && setterOf(m, start)
  return {
    serving: start?.server ?? null,
    six: start?.us ?? null,
    us: setter ? start.us!.indexOf(setter) + 1 : null,
    them: start?.them ?? null,
  }
}

/**
 * Goes through a set. A team turns when it wins a rally the other one served. Recorded serves and receptions correct
 * what a forgotten point would shift: they tell who serves, and our server is always in position 1.
 */
export function followSet(m: Match, set: number): Step[] {
  let f = startOf(m, set)
  const actions = chrono(m.actions.filter((a) => a.set === set))
  const points = countedPoints({ ...m, actions })
  let firstRally = true
  /** The server of the rally is known. */
  let seen = false
  return actions.map((action) => {
    if (action.type === 'substitution') {
      const { playerId, outId } = action
      if (f.six && !f.six.includes(playerId!)) f = { ...f, six: f.six.map((id) => (id === outId ? playerId! : id)) }
    }
    const server = action.type === 'serve' ? action.side : action.type === 'reception' && !seen ? other[action.side] : null
    if (server) {
      seen = true
      if (server !== f.serving) f = { ...(firstRally || !f.serving ? f : turn(f, server)), serving: server }
      if (action.type === 'serve' && server === 'us')
        for (let n = f.six?.indexOf(action.playerId!) ?? 0; n > 0; n--) f = turn(f, 'us')
    }
    const during = f
    const point = points.get(action.id) ?? null
    if (point) {
      if (f.serving === other[point]) f = turn(f, point)
      f = { ...f, serving: point }
      firstRally = seen = false
    }
    return { action, during, after: f, point }
  })
}

/** Formation at this moment of the set, or null when the starting positions are not known. */
export function formationAt(m: Match, set: number, moment: Moment): Formation | null {
  if (!m.withScore || !m.rotations?.[set]) return null
  return followSet(m, set).findLast((s) => compare(s.action, moment) <= 0)?.after ?? startOf(m, set)
}

export const rallies = (m: Match): Rally[] =>
  [...new Set(m.actions.map((a) => a.set))].sort().flatMap((set) =>
    followSet(m, set).flatMap(({ action, during, point }) => (point ? [{ set, action, winner: point, formation: during }] : [])),
  )

/** Side serving first: read from the actions, otherwise the teams alternate. */
export function firstServer(m: Match, set: number): Side {
  const known = (s: number): Side | null => {
    const first = m.rotations?.[s]?.server
    if (first) return first
    for (const step of followSet(m, s)) {
      if (step.during.serving) return step.during.serving
      if (step.point) return null
    }
    return null
  }
  for (let s = set; s > 0; s--) {
    const server = known(s)
    if (server) return (set - s) % 2 ? other[server] : server
  }
  return 'us'
}

export interface RotationLine {
  /** Position of the setter, from 1 to 6. */
  rotation: number
  won: Rally[]
  lost: Rally[]
}

/** Points won and lost by a team in each of its rotations. */
export const byRotation = (l: Rally[], side: Side): RotationLine[] =>
  [1, 2, 3, 4, 5, 6].map((rotation) => {
    const own = l.filter((r) => r.formation[side] === rotation)
    return { rotation, won: own.filter((r) => r.winner === side), lost: own.filter((r) => r.winner !== side) }
  })
