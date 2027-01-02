// Writes a match as a DataVolley file (.dvw), for coaches who use that program.
// The format is not published: this follows the files and the readers of the openvolley project (https://openvolley.org).

import { LENGTH, NET, WIDTH } from './court.ts'
import { finalScores, type Action, type Match, type Player, type Point, type Side } from './model.ts'
import { followSet, setterOf, type Formation, type Step } from './rotation.ts'

/** Actions within this many seconds of the point still describe the same rally. */
const SAME_RALLY = 8
const other = { us: 'them', them: 'us' } as const
/** Our team is written as the home team, wherever the match was played. */
const TEAM: Record<Side, string> = { us: '*', them: 'a' }
const LETTERS: Partial<Record<Action['type'], string>> = { serve: 'S', reception: 'R', setting: 'E', attack: 'A', block: 'B', dig: 'D' }
/** DataVolley has no "unknown" type of serve: without a style, it is a float serve. */
const SERVE_TYPES: Record<string, string> = { float: 'H', jump_float: 'M', jump: 'Q' }
const ATTACK_WAYS: Record<string, string> = { hard: 'H', placed: 'P', tip: 'T' }
/** For DataVolley, "=" is a lost point: our late or misplaced block only is a poor one. */
const GRADES: Record<string, string> = { '-': '=', '0': '-', '+': '+', '++': '#', 'B-': '-', 'B+': '+', 'H-': '-', 'H+': '+' }
const grade = (a: Action) => (a.type === 'block' && (a.result === '-' || a.result === 'X') ? '-' : GRADES[a.result!])
/** What a serve was worth, from the reception. */
const SERVE_FROM_RECEPTION: Record<string, string> = { '-': '#', '0': '+', '+': '-', '++': '-' }

/** Point won on one's own serve (p), or on the other one's (s). */
const phaseOf = (f: Formation, side: Side) => (f.serving === side ? 'p' : f.serving ? 's' : '')

const two = (n: number) => String(n).padStart(2, '0')
const clean = (s: string) => s.replace(/[;\r\n]+/g, ',').trim()
const clock = (t: number) => [t / 3600, (t / 60) % 60, t % 60].map((x) => two(Math.floor(x))).join('.')

/** Text in the encoding of DataVolley files: one byte per character, accents of western Europe included. */
export function encode(s: string): Uint8Array<ArrayBuffer> {
  const bytes = [...s.replaceAll('œ', 'oe').replaceAll('Œ', 'Oe').normalize('NFC')].flatMap((c) => {
    if (c === '’') return [0x27]
    if (c.charCodeAt(0) < 256) return [c.charCodeAt(0)]
    return [...c.normalize('NFD')].map((x) => x.charCodeAt(0)).filter((x) => x < 0x300 || x > 0x36f).map((x) => (x < 256 ? x : 0x3f))
  })
  return new Uint8Array(bytes)
}
/** The same text for the columns that keep every character. */
const exact = (s: string) => {
  const codes = Array.from({ length: s.length }, (_, i) => s.charCodeAt(i))
  const size = codes.some((c) => c > 255) ? 4 : 2
  return s && `\u000f${size}${codes.map((c) => c.toString(16).toUpperCase().padStart(size, '0')).join('')}`
}

/** Position as seen by the team playing the ball, whose side is at the bottom. Whole court: x and y from 0 to 9 and 18. */
const facing = ([x, y]: Point, side: Side): Point => (side === 'us' ? [x, LENGTH - y] : [WIDTH - x, y])

/** Cell of the 100 × 101 grid used by DataVolley, which covers the court and its surroundings. */
export function cell(p: Point, side: Side): string {
  const [x, y] = facing(p, side)
  const column = Math.min(100, Math.max(1, Math.round(11 + (x / WIDTH) * 80)))
  const row = Math.min(101, Math.max(1, Math.round(11 + (y / LENGTH) * 81)))
  return String((row - 1) * 100 + column).padStart(4, '0')
}
/** One of the 9 zones of DataVolley, with its quarter from A to D, seen by the team on that side of the court. */
export function zoneOf9(p: Point, side: Side): string {
  const [fx, fy] = facing(p, side)
  const [x, y] = fy > NET ? [WIDTH - fx, LENGTH - fy] : [fx, fy]
  const at = (v: number, size: number, last: number) => Math.min(last, Math.max(0, Math.floor(v / size)))
  const zone = [[5, 6, 1], [7, 8, 9], [4, 3, 2]][at(y, 3, 2)][at(x, 3, 2)]
  const [right, front] = [at(x, 1.5, 5) % 2, at(y, 1.5, 5) % 2]
  return `${zone}${front ? (right ? 'B' : 'C') : right ? 'A' : 'D'}`
}
/** Serves start from 5, 7, 6, 9 or 1, from left to right. */
const serveZone = (p: Point, side: Side) => [5, 7, 6, 9, 1][Math.min(4, Math.max(0, Math.floor(facing(p, side)[0] / 1.8)))]

/** Letters after the grade: combination, target, start, end, quarter, way of playing, players, details. */
function details(a: Action): string {
  if (a.type === 'setting') return `~~~~${a.zone ?? '~'}~${a.result!.startsWith('B') ? 3 : 2}`
  if (!a.from) return a.type === 'attack' && a.style ? `~~~~~~${ATTACK_WAYS[a.style] ?? '~'}` : ''
  const serve = a.type === 'serve'
  const start = serve ? serveZone(a.from, a.side) : zoneOf9(a.from, a.side)[0]
  const way = (!serve && ATTACK_WAYS[a.style ?? '']) || '~'
  if (!a.to) return `~~~${start}~~${way}`
  const [x, y] = facing(a.to, a.side)
  const [inNet, long, wide] = [y < NET, y > LENGTH, x < 0 || x > WIDTH]
  const end = inNet || long || wide ? '~~' : zoneOf9(a.to, a.side)
  const why = a.result !== '-' ? '' : inNet ? 'N' : long ? 'O' : wide && !serve ? 'S' : ''
  return `~~~${start}${end}${way}${why && `~${why}`}`
}

type Six = (string | null)[]

/** Numbers of the opponents in their starting positions, as far as their serves tell. */
function theirSix(steps: Step[], start: number | undefined, numberOf: (id: string | null) => string): Six {
  const six: Six = Array(6).fill(null)
  if (!start) return six
  for (const { action: a, during } of steps)
    if (a.type === 'serve' && a.side === 'them' && a.playerId && during.them) six[(start - during.them + 6) % 6] ??= numberOf(a.playerId)
  return six
}

export function toDataVolley(m: Match): string {
  const numbers = new Map([...m.players, ...m.opponentPlayers].map((p) => [p.id, two(p.number)]))
  const numberOf = (id: string | null) => numbers.get(id ?? '') ?? '$$'
  const sets = finalScores(m)
  const lines: string[] = []
  /** Starting position of the players in each set, "*" for those who came in. */
  const places = new Map<string, Record<number, string>>()
  const place = (key: string, set: number, where: string) => places.set(key, { [set]: where, ...places.get(key) })
  const partials: string[] = []

  for (const { set, finished, ...final } of sets) {
    const start = m.rotations?.[set]
    const steps = followSet(m, set)
    const opponents = theirSix(steps, start?.them, numberOf)
    const setter = start && setterOf(m, start)
    start?.us?.forEach((id, i) => place(numberOf(id), set, String(i + 1)))
    opponents.forEach((n, i) => n && place(`a${n}`, set, String(i + 1)))
    for (const { action: a } of steps) {
      if (a.type === 'substitution') place(numberOf(a.playerId), set, '*')
      else if (a.playerId) place(a.side === 'us' ? numberOf(a.playerId) : `a${numberOf(a.playerId)}`, set, '*')
    }

    const write = (code: string, f: Formation, a: Pick<Action, 't' | 'video'> | null, phase = '', path = ['', '', '']) => {
      const turned = start?.them && f.them ? (start.them - f.them + 6) % 6 : 0
      const theirs = opponents.map((_, i) => opponents[(i + turned) % 6])
      const time = a ? [clock(a.t), set, f.us ?? 0, f.them ?? 0, (a.video ?? 0) + 1, Math.round(a.t)] : ['', set, f.us ?? 0, f.them ?? 0, '', '']
      const six = (l: Six) => l.map((n) => (n ? Number(n) : ''))
      lines.push([code, phase, '', '', ...path, ...time, '', ...six(f.six?.map(numberOf) ?? Array(6).fill(null)), ...six(theirs), ''].join(';'))
    }

    if (steps[0]) {
      const { during } = steps[0]
      if (during.us) {
        write(`*P${numberOf(setter ?? null)}>LUp`, during, null)
        write(`*z${during.us}>LUp`, during, null)
      }
      if (during.them) {
        const theirSetter = opponents[during.them - 1]
        if (theirSetter) write(`aP${theirSetter}>LUp`, during, null)
        write(`az${during.them}>LUp`, during, null)
      }
    }
    const score = { us: 0, them: 0 }
    const last = set === m.settings.maxSets
    const marks = last ? [5, 10, 12] : [8, 16, 21]
    const reached: string[] = []
    let setterNow = setter ?? null
    let served = false
    /** Rally already won: the last actions of the losing side, recorded just after, still come before the point. */
    let over: (Step & { end: Action }) | null = null
    /** Side winning the rally, according to the actions themselves. */
    let proof: Side | null = null
    let previous: Action | null = null
    const close = () => {
      if (!over) return
      const { end: a, during, after } = over
      const point = over.point!
      const loser = other[point]
      // Nothing tells how the point was won: DataVolley marks it with this pair.
      if (proof !== point) for (const side of [point, loser]) write(`${TEAM[side]}$$&H${side === point ? '#' : '='}`, during, a, phaseOf(during, side))
      score[point]++
      if (reached.length < marks.length && Math.max(score.us, score.them) === marks[reached.length]) reached.push(`${score.us}-${score.them}`)
      write(`${TEAM[point]}p${two(score.us)}:${two(score.them)}`, after, a)
      if (during.serving === loser && after[point]) write(`${TEAM[point]}z${after[point]}`, after, a)
      over = null
      proof = null
      served = false
    }
    for (const step of steps) {
      const { action: a, after, point } = step
      const sameRally = over && (over.action.video ?? 0) === (a.video ?? 0) && a.t - over.action.t <= SAME_RALLY
      // Without the points, a pause is all that separates two rallies.
      if (previous && ((previous.video ?? 0) !== (a.video ?? 0) || a.t - previous.t > SAME_RALLY)) served = false
      previous = a
      if (!sameRally || a.type === 'serve' || a.type === 'substitution') close()
      const during = over?.during ?? step.during
      if (a.type === 'substitution') {
        write(`*c${numberOf(a.outId!)}:${numberOf(a.playerId)}`, after, a)
        if (setterNow && a.outId === setterNow) {
          setterNow = a.playerId
          write(`*P${numberOf(setterNow)}`, after, a)
        }
      } else if (LETTERS[a.type]) {
        if (a.type === 'reception' && !served) {
          // The serve was not recorded, but the reception tells that it took place and what it was worth.
          const server = other[a.side]
          const opponent = start?.them && during.them ? opponents[(start.them - during.them + 6) % 6] : null
          write(`${TEAM[server]}${(server === 'us' ? during.six && numberOf(during.six[0]) : opponent) ?? '$$'}SH${SERVE_FROM_RECEPTION[a.result!]}`, during, a)
        }
        if (a.type === 'serve' || a.type === 'reception') served = true
        const type = a.type === 'serve' || a.type === 'reception' ? (SERVE_TYPES[a.style ?? ''] ?? 'H') : 'O'
        const path = a.from ? [cell(a.from, a.side), '-1-1', a.to ? cell(a.to, a.side) : '-1-1'] : undefined
        write(`${TEAM[a.side]}${numberOf(a.playerId)}${LETTERS[a.type]}${type}${grade(a)}${details(a)}`, during, a, point ? phaseOf(during, a.side) : '', path)
      }
      if (point) over = { ...step, end: a }
      if (over) over.end = a
      const result = LETTERS[a.type] && grade(a)
      if (result === '#' && a.type !== 'reception') proof = a.side
      if (result === '=') proof = other[a.side]
    }
    close()
    if (finished && steps.length) {
      const { action, after } = steps.at(-1)!
      lines.push([`**${set}set`, '', '', '', '', '', '', clock(action.t), set, after.us ?? 0, after.them ?? 0, ...Array(16).fill('')].join(';'))
    }
    if (!steps.length) {
      partials[set] = `True;;;;${final.us}-${final.them};;`
      continue
    }
    const played = steps.map((s) => s.action).filter((a) => (a.video ?? 0) === (steps[0].action.video ?? 0))
    const minutes = Math.max(1, Math.round((played.at(-1)!.t - played[0].t) / 60))
    partials[set] = `True;${[0, 1, 2].map((i) => reached[i] ?? '').join(';')};${final.us || final.them ? `${final.us}-${final.them}` : ''};${minutes};`
  }

  const won = (side: Side) => sets.filter((s) => s.finished && s[side] > s[other[side]]).length
  const roster = (l: Player[], side: Side, from: number) =>
    l.map((p, i) => {
      const key = `${side === 'us' ? '' : 'a'}${two(p.number)}`
      const where = [1, 2, 3, 4, 5].map((s) => places.get(key)?.[s] ?? '')
      const role = { libero: '1', outside: '2', opposite: '3', middle: '4', setter: '5' }[p.position] ?? ''
      const name = clean(p.name) || String(p.number)
      return [side === 'us' ? 0 : 1, p.number, from + i, ...where, `${side === 'us' ? 'HOME' : 'AWAY'}-${two(p.number)}`, name, '', '', p.position === 'libero' ? 'L' : '', role, 'False', '', '', exact(name), '', '', ''].join(';')
    })
  const team = (name: string, side: Side) => [side === 'us' ? 'HOME' : 'AWAY', clean(name), won(side), '', '', 16777215, exact(clean(name)), '', '', ''].join(';')
  const [year, month, day] = m.date.split('-')
  const now = new Date()
  const written = `${two(now.getDate())}/${two(now.getMonth() + 1)}/${now.getFullYear()} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`
  const origin = (key: string) => [`${key}-DAY: ${written}`, `${key}-IDP: DVW`, `${key}-PRG: VolleySis`, `${key}-REL: 1`, `${key}-VER: `, `${key}-NAM: `]

  return [
    '[3DATAVOLLEYSCOUT]', 'FILEFORMAT: 2.0', ...origin('GENERATOR'), ...origin('LASTCHANGE'),
    '[3MATCH]', `${day}/${month}/${year};;;;;;;;1252;1;Z;0;;;;`, ';;12345;;;;;;',
    '[3TEAMS]', team(m.team, 'us'), team(m.opponent, 'them'),
    '[3MORE]', ';;;;;;;;;;', ';0;0;',
    '[3COMMENTS]', '',
    '[3SET]', ...[1, 2, 3, 4, 5].map((s) => partials[s] ?? 'True;;;;;;'),
    '[3PLAYERS-H]', ...roster(m.players, 'us', 1),
    '[3PLAYERS-V]', ...roster(m.opponentPlayers, 'them', m.players.length + 1),
    '[3ATTACKCOMBINATION]', '[3SETTERCALL]',
    '[3WINNINGSYMBOLS]', '=~~~#~~~=~~~~~~~=/~~#~~~=/~~#~~~=~~~~~~~=~~~~~~~=~~~~~~~',
    '[3RESERVE]',
    '[3VIDEO]', ...m.videos.map((v, i) => `Camera${i}=${clean(v.name)}`),
    '[3SCOUT]', ...lines, '',
  ].join('\r\n')
}
