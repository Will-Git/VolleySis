import { writePoints } from './legacy.ts'
import { DEFAULT_SETTINGS, isSetOver, scores, type Action, type Match, type Player, type Point, type Result, type Side } from './model.ts'

/** Made-up match, to discover the statistics without recording anything. */
export function sampleMatch(id: string): Match {
  let seed = 20260
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const pick = <T,>(choices: [T, number][]): T => {
    let x = random() * choices.reduce((s, c) => s + c[1], 0)
    for (const [v, weight] of choices) if ((x -= weight) < 0) return v
    return choices[0][0]
  }
  const roster = (key: string, l: [number, string, string][]): Player[] =>
    l.map(([number, name, position]) => ({ id: `ex-${key}${number}`, number, name, position }))
  const players = roster('n', [
    [1, 'Camille', 'setter'],
    [9, 'Alix', 'opposite'],
    [4, 'Noa', 'middle'],
    [12, 'Charlie', 'middle'],
    [7, 'Sacha', 'outside'],
    [11, 'Lou', 'outside'],
    [15, 'Eden', 'libero'],
    [5, 'Jo', 'outside'],
  ])
  const opponentPlayers = roster('a', [
    [3, '', 'setter'],
    [6, '', 'outside'],
    [8, '', 'opposite'],
    [10, '', 'middle'],
    [14, '', 'outside'],
    [17, '', 'middle'],
  ])
  // Both sixes, in serving order.
  const [ourOrder, theirOrder] = [[1, 7, 4, 9, 11, 12], [3, 6, 10, 8, 14, 17]]
  const rotations: Match['rotations'] = {}
  const p = (n: number) => `ex-n${n}`

  const actions: Action[] = []
  let t = 60
  const record = (a: Pick<Action, 'type'> & Partial<Action>, set: number, dt: number, side: Side = 'us') => {
    t += dt
    actions.push({ id: `ex-a${actions.length}`, t: Math.round(t * 10) / 10, set, side, playerId: null, result: null, ...a })
  }
  const near = ([x, y]: Point, spread: number): Point =>
    [x + (random() - 0.5) * spread, y + (random() - 0.5) * spread].map((v) => Math.round(v * 10) / 10) as Point
  const attack = (set: number) => {
    const [who, zone] = pick<[string, number]>([[[p(7), 4], 5], [[p(9), 2], 6], [[p(11), 4], 4], [[p(4), 3], 3], [[p(12), 3], 2]])
    record({ type: 'setting', playerId: p(1), result: pick<Result>([['H+', 8], ['H-', 1], ['B+', 2], ['B-', 1]]), zone }, set, 1.5)
    const result = pick<Result>([['++', 9], ['+', 4], ['0', 7], ['-', 4]])
    record({ type: 'attack', playerId: who, result }, set, 1.3)
    return result
  }
  const opponentAttack = (set: number, result: Result) => {
    // Outside hitter 6 mostly attacks cross-court from zone 4, opposite 8 down the line from zone 2.
    const [number, from, to] = pick<[number, Point, Point]>([
      [[6, [8.2, 7.8], [1.8, 15.5]], 6],
      [[6, [8.2, 7.8], [8, 16]], 2],
      [[14, [8.2, 7.8], [4.5, 16]], 4],
      [[8, [0.8, 7.8], [1, 15.8]], 5],
      [[8, [0.8, 7.8], [7.2, 13]], 2],
      [[10, [4.5, 8], [5.5, 13]], 3],
    ])
    const style = pick([['hard', 6], ['placed', 3], ['tip', 2]])
    const end: Point = result === '-' ? [to[0], 19] : style === 'tip' ? [4.5, 11] : to
    record({ type: 'attack', playerId: `ex-a${number}`, result, from: near(from, 1), to: near(end, 2), style }, set, 3, 'them')
  }

  for (let set = 1, won = [0, 0]; Math.max(...won) < 3; set++) {
    let weServe = set % 2 === 1
    // They do not start every set in the same rotation.
    let [server, theirServer] = [0, 7 - set]
    rotations[set] = { server: weServe ? 'us' : 'them', us: ourOrder.map(p), them: set === 1 ? 1 : set }
    for (;;) {
      const score = scores({ actions: writePoints(actions), withScore: true }).find((s) => s.set === set)
      if (score && isSetOver(score, DEFAULT_SETTINGS)) {
        won[score.us > score.them ? 0 : 1]++
        break
      }
      t += 14 + random() * 12
      let point: boolean | null = null
      if (weServe) {
        const result = pick<Result>([['++', 2], ['+', 6], ['0', 13], ['-', 3]])
        record({ type: 'serve', playerId: p(ourOrder[server % 6]), result }, set, 0)
        if (result === '++') point = true
        if (result === '-') point = false
      } else {
        const reception = pick<Result>([['-', 1.6], ['0', 5], ['+', 7], ['++', 7]])
        const error = random() < 0.11
        const number = theirOrder[theirServer % 6]
        const [x, style] = { 3: [1, 'float'], 6: [4, 'jump_float'], 8: [1.5, 'jump'], 14: [7.5, 'float'] }[number] as [number, string] | undefined ?? [2, 'float']
        const to: Point = error ? [4.5, 19] : pick<Point>([[[1.5, 15.5], 5], [[4.5, 16], 3], [[7.8, 15], 2]])
        const result: Result = error ? '-' : reception === '-' ? '++' : reception === '0' ? '+' : '0'
        record({ type: 'serve', playerId: `ex-a${number}`, result, from: near([x, -1], 1), to: near(to, 2), style }, set, 0, 'them')
        if (error) point = true
        else {
          record({ type: 'reception', playerId: pick([[p(15), 6], [p(7), 4], [p(11), 4]]), result: reception }, set, 1)
          if (reception === '-') point = false
        }
      }
      let ourBall = !weServe
      while (point === null) {
        if (ourBall) {
          const result = attack(set)
          if (result === '++') point = true
          if (result === '-') point = false
        } else {
          const result = pick<Result | 'blocked'>([['++', 5], ['+', 4], ['0', 6], ['-', 2.5], ['blocked', 2]])
          opponentAttack(set, result === 'blocked' ? '0' : result)
          if (result === 'blocked') {
            record({ type: 'block', playerId: pick([[p(4), 5], [p(12), 4], [p(9), 2]]), result: '++' }, set, 0.5)
            point = true
          } else if (result === '-') {
            point = true
          } else {
            const who = pick([[p(15), 6], [p(1), 3], [p(7), 3], [p(11), 3]])
            record({ type: 'dig', playerId: who, result: result === '++' ? '-' : result === '+' ? '0' : '+' }, set, 0.8)
            if (result === '++') point = false
          }
        }
        ourBall = !ourBall
      }
      if (point && !weServe) server++
      if (!point && weServe) theirServer++
      weServe = point
    }
    t += 180
  }
  return {
    id,
    version: 0,
    updatedAt: new Date().toISOString(),
    date: new Date().toLocaleDateString('sv-SE'),
    team: SAMPLE_TEAM,
    opponent: SAMPLE_OPPONENT,
    players,
    opponentPlayers,
    actions: writePoints(actions),
    settings: DEFAULT_SETTINGS,
    withScore: true,
    videos: [],
    // Jo stays on the bench.
    lineups: { 1: players.slice(0, 7).map((x) => x.id) },
    rotations,
  }
}

const SAMPLE_TEAM = 'Sample Volley'
const SAMPLE_OPPONENT = 'Fictional Team'
/** The sample never serves as a model for a new match. "Exemple Volley" comes from the first trial versions. */
export const isSample = (team: string) => team === SAMPLE_TEAM || team === 'Exemple Volley'
