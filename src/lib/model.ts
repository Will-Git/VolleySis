// Data model.

export type Skill = 'serve' | 'reception' | 'setting' | 'attack' | 'block' | 'dig'
/** Points counted by hand: one for us, or one for the opponent. */
export type MatchEvent = 'opponent_error' | 'opponent_point'
/** One player comes in (`playerId`), another goes out (`outId`). Counts neither in the score nor in the statistics. */
export type Substitution = 'substitution'
/** Grades of the club's stat sheet. When setting, "B" is a bump set and "H" a hand set. */
export type Result = '-' | '0' | '+' | '++' | 'X' | 'B-' | 'B+' | 'H-' | 'H+'
/** Position on the court, in metres. See `court.ts` for the axes. */
export type Point = [x: number, y: number]
export type Side = 'us' | 'them'

export interface Player {
  id: string
  number: number
  name: string
  /** One of `POSITIONS`, or empty. */
  position: string
}

export interface Action {
  id: string
  /** Time in the video, in seconds. */
  t: number
  /** Index of the video in `Match.videos`. Missing for the first one. */
  video?: number
  set: number
  type: Skill | MatchEvent | Substitution
  /** Team playing the ball. */
  side: Side
  playerId: string | null
  result: Result | null
  /** Path of a serve or an attack. */
  from?: Point
  to?: Point
  /** One of `STYLES`. */
  style?: string
  /** Zone the setter plays to, from 1 to 6. */
  zone?: number
  /** Player going out, for a substitution. */
  outId?: string
  /** Side winning the rally with this action. Only set by hand, or on matches recorded when points followed from the results. */
  forcedPoint?: Side | 'none'
  /** Kept as a clip. */
  clip?: boolean
}

export interface Settings {
  setPoints: number
  lastSetPoints: number
  maxSets: number
  /** Seconds kept before and after the recorded time. */
  before: number
  after: number
}

export interface Video {
  id: string
  name: string
  size: number
  /** Set being played when this video starts. */
  set: number
}

/** How a set starts, to follow the rotations. */
export interface SetStart {
  server: Side
  /** Our six players, from position 1 to position 6. */
  us?: string[]
  /** Setter naming our rotations, when the roster is not enough to tell. */
  setter?: string
  /** Position of the opponent's setter, from 1 to 6. */
  them?: number
}

/** Clip saved next to the match, with the part of the video it shows. */
export interface ClipFile {
  name: string
  start: number
  end: number
}

export interface Match {
  id: string
  version: number
  updatedAt: string
  date: string
  team: string
  opponent: string
  players: Player[]
  opponentPlayers: Player[]
  actions: Action[]
  settings: Settings
  /** The points are counted by hand. Otherwise there is no running score, and no rotation. */
  withScore: boolean
  /** Final scores typed by hand, by set. They replace the counted ones. */
  results?: Record<string, [us: number, them: number]>
  /** One video for the whole match, or several, in set order. */
  videos: Video[]
  /** Players starting each set. A set without a lineup reuses the previous one. */
  lineups?: Record<string, string[]>
  /** Starting positions of each set, when the rotations are followed. */
  rotations?: Record<string, SetStart>
  /** Saved clips, by action id. */
  clipFiles?: Record<string, ClipFile>
}

export type MatchSummary = Pick<Match, 'id' | 'date' | 'team' | 'opponent' | 'updatedAt'> & {
  sets: FinalScore[]
  /** Actions of each analysis. */
  actionCount: Record<Side, number>
}

export interface Score {
  set: number
  us: number
  them: number
}
export type FinalScore = Score & { finished: boolean }

export const DEFAULT_SETTINGS: Settings = {
  setPoints: 25,
  lastSetPoints: 15,
  maxSets: 5,
  before: 3,
  after: 5,
}

// Labels are in English here and translated when displayed.
export const POSITIONS: { id: string; label: string; plural: string }[] = [
  { id: 'setter', label: 'Setter', plural: 'Setters' },
  { id: 'opposite', label: 'Opposite', plural: 'Opposites' },
  { id: 'middle', label: 'Middle blocker', plural: 'Middle blockers' },
  { id: 'outside', label: 'Outside hitter', plural: 'Outside hitters' },
  { id: 'libero', label: 'Libero', plural: 'Liberos' },
]

export interface ResultDef {
  code: Result
  label: string
}

export interface SkillDef {
  id: Skill
  label: string
  key: string
  results: ResultDef[]
}

const r = (code: Result, label: string): ResultDef => ({ code, label })

export const SKILLS: SkillDef[] = [
  {
    id: 'serve',
    label: 'Serve',
    key: 's',
    results: [r('-', 'Direct error'), r('0', 'Easy'), r('+', 'Puts in trouble'), r('++', 'Ace')],
  },
  {
    id: 'reception',
    label: 'Reception',
    key: 'r',
    results: [r('-', 'Lost point'), r('0', 'Free ball'), r('+', 'Good'), r('++', 'Perfect')],
  },
  {
    id: 'setting',
    label: 'Set',
    key: 'p',
    results: [r('B-', 'Bad bump set'), r('B+', 'Good bump set'), r('H-', 'Bad hand set'), r('H+', 'Good hand set')],
  },
  {
    id: 'attack',
    label: 'Attack',
    key: 'a',
    results: [r('-', 'Direct error'), r('0', 'Free ball'), r('+', 'Puts in trouble'), r('++', 'Kill')],
  },
  {
    id: 'block',
    label: 'Block',
    key: 'b',
    results: [r('X', 'Late'), r('-', 'Out of position'), r('+', 'Touch'), r('++', 'Kill block')],
  },
  {
    id: 'dig',
    label: 'Dig',
    key: 'd',
    results: [r('-', 'Missed'), r('0', 'Free ball'), r('+', 'Kept in play')],
  },
]

export const STYLES: Partial<Record<Skill, { id: string; label: string }[]>> = {
  serve: [
    { id: 'float', label: 'Float' },
    { id: 'jump_float', label: 'Jump float' },
    { id: 'jump', label: 'Jump serve' },
  ],
  attack: [
    { id: 'hard', label: 'Hard' },
    { id: 'placed', label: 'Placed' },
    { id: 'tip', label: 'Tip' },
    { id: 'block_out', label: 'Block-out' },
  ],
}
export const styleLabel = (id: string) =>
  Object.values(STYLES).flat().find((s) => s.id === id)?.label ?? id

/** Skills recorded with a start and an end on the court. */
export const hasPath = (type: Action['type']) => type === 'serve' || type === 'attack'

export const EVENTS: { id: MatchEvent; label: string; key: string; point: Side }[] = [
  { id: 'opponent_error', label: 'Point for us', key: 'f', point: 'us' },
  { id: 'opponent_point', label: 'Point for them', key: 'v', point: 'them' },
]

export const skillDef = (type: Action['type']) => SKILLS.find((s) => s.id === type)
export const resultDef = (a: Pick<Action, 'type' | 'result'>) =>
  skillDef(a.type)?.results.find((x) => x.code === a.result)

/** A point counted by hand, without a player. */
export const isPoint = (a: Action) => EVENTS.some((e) => e.id === a.type)

/** Side getting a point. A result never gives one by itself: each team is analysed on its own, so nothing tells the whole score. */
export function pointOf(a: Action): Side | null {
  if (a.forcedPoint) return a.forcedPoint === 'none' ? null : a.forcedPoint
  return EVENTS.find((e) => e.id === a.type)?.point ?? null
}

export type Moment = Pick<Action, 't' | 'video'>
const videoIndex = (a: Moment) => a.video ?? 0
export const compare = (a: Moment, b: Moment) => videoIndex(a) - videoIndex(b) || a.t - b.t
/** Match order: video after video, then time in the video. */
export const chrono = (actions: Action[]) => [...actions].sort(compare)

/** Points by action id. None when the score is not followed. */
export const countedPoints = (m: Pick<Match, 'actions' | 'withScore'>): Map<string, Side> =>
  new Map(m.withScore ? m.actions.flatMap((a) => {
    const p = pointOf(a)
    return p ? [[a.id, p] as const] : []
  }) : [])

/** Every set played, with its typed or counted score: 0–0 when nothing is known. */
export function scores(m: Pick<Match, 'actions' | 'withScore' | 'results'>): Score[] {
  const points = countedPoints(m)
  const bySet = new Map<number, Score>()
  for (const a of m.actions) {
    const s = bySet.get(a.set) ?? { set: a.set, us: 0, them: 0 }
    const p = points.get(a.id)
    if (p) s[p]++
    bySet.set(a.set, s)
  }
  for (const [set, [us, them]] of Object.entries(m.results ?? {})) bySet.set(Number(set), { set: Number(set), us, them })
  return [...bySet.values()].sort((a, b) => a.set - b.set)
}
/** "25–21", or nothing when the score is not known. */
export const scoreText = (s: Score) => (s.us || s.them ? `${s.us}–${s.them}` : '')

export function isSetOver(s: Score, settings: Settings): boolean {
  const target = s.set === settings.maxSets ? settings.lastSetPoints : settings.setPoints
  return Math.max(s.us, s.them) >= target && Math.abs(s.us - s.them) >= 2
}

/**
 * Set an action recorded at this moment belongs to: the one of the closest action on the video, of either team, since the
 * longest pause is the one between two sets. Moving on to the next set is a choice, made while recording the first team.
 */
export function setAt(moment: Moment, { actions, videos }: Pick<Match, 'actions' | 'videos'>): number {
  const here = chrono(actions).filter((a) => videoIndex(a) === videoIndex(moment))
  const before = here.findLast((a) => a.t <= moment.t)
  const after = here.find((a) => a.t > moment.t)
  const closest = before && after ? (after.t - moment.t < moment.t - before.t ? after : before) : (before ?? after)
  return closest?.set ?? videos[videoIndex(moment)]?.set ?? 1
}

/** Sorts the videos by set, and keeps every action on its own video. */
function sortVideos(m: Match, videos: Video[]): Match {
  const sorted = [...videos].sort((a, b) => a.set - b.set)
  return {
    ...m,
    videos: sorted,
    actions: m.actions.map((a) => {
      const i = sorted.findIndex((v) => v.id === m.videos[videoIndex(a)]?.id)
      return i < 0 || i === videoIndex(a) ? a : { ...a, video: i || undefined }
    }),
  }
}

/** Adds videos. The set comes from the file name ("set 2", "S2"), otherwise it is the next one. */
export function addVideos(m: Match, files: { id: string; name: string; size: number }[]): Match {
  const videos = [...m.videos]
  let last = videos.length ? Math.max(...videos.map((v) => v.set), ...m.actions.map((a) => a.set)) : 0
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    const named = Number(/(?:^|[^a-z])s(?:et)?[\s_-]*([1-9])(?!\d)/i.exec(f.name)?.[1])
    const free = named <= m.settings.maxSets && !videos.some((v) => v.set === named)
    const set = free ? named : Math.min(last + 1, m.settings.maxSets)
    last = Math.max(last, set)
    videos.push({ ...f, set })
  }
  // Actions recorded before any video was opened belong to the first one.
  return m.videos.length ? sortVideos(m, videos) : { ...m, videos: videos.sort((a, b) => a.set - b.set) }
}

/** Changes the set shown by a video, and shifts its actions by as much. */
export function placeVideo(m: Match, id: string, set: number): Match {
  const i = m.videos.findIndex((v) => v.id === id)
  if (i < 0) return m
  const shift = set - m.videos[i].set
  const actions = m.actions.map((a) => (videoIndex(a) === i ? { ...a, set: Math.min(9, Math.max(1, a.set + shift)) } : a))
  return sortVideos({ ...m, actions }, m.videos.map((v) => (v.id === id ? { ...v, set } : v)))
}

export const removeVideo = (m: Match, id: string): Match => sortVideos(m, m.videos.filter((v) => v.id !== id))

export function lineupFor(m: Match, set: number): string[] | null {
  for (let s = set; s > 0; s--) if (m.lineups?.[s]) return m.lineups[s]
  return null
}

/** Players on the court at this moment of the set. `null` until a lineup is given. A substitute takes the place of the player going out. */
export function playersOnCourt(m: Match, set: number, moment: Moment): string[] | null {
  const lineup = lineupFor(m, set)
  if (!lineup) return null
  const present = [...lineup]
  for (const a of chrono(m.actions)) {
    if (a.type !== 'substitution' || a.set !== set || compare(a, moment) > 0) continue
    const place = present.indexOf(a.outId!)
    if (present.includes(a.playerId!)) continue
    present.splice(place < 0 ? present.length : place, 1, a.playerId!)
  }
  return present
}

/** Changes the set of an action, and of the following ones that were in the same set. */
export function changeSet(actions: Action[], id: string, set: number): Action[] {
  const target = actions.find((a) => a.id === id)
  if (!target) return actions
  return actions.map((a) => (a.id === id || (a.set === target.set && compare(a, target) > 0) ? { ...a, set } : a))
}

export const clipRange = (a: Action, { before, after }: Settings, duration = Infinity) => ({
  start: Math.max(0, a.t - before),
  end: Math.min(duration, a.t + after),
})

/** The saved clip still shows what is asked: neither the time of the action nor the length changed since. */
export function isClipSaved(a: Action, m: Pick<Match, 'clipFiles' | 'settings'>): boolean {
  const [f, wanted] = [m.clipFiles?.[a.id], clipRange(a, m.settings)]
  return !!f && f.start === wanted.start && f.end === wanted.end
}

export const finalScores = (m: Match): FinalScore[] =>
  scores(m).map((s) => ({ ...s, finished: isSetOver(s, m.settings) || (!!m.results?.[s.set] && s.us !== s.them) }))

/** Sets won by each side, such as "3–1". Empty until a set is over. */
export function setsWon(sets: FinalScore[]): string {
  const finished = sets.filter((s) => s.finished)
  const us = finished.filter((s) => s.us > s.them).length
  return finished.length ? `${us}–${finished.length - us}` : ''
}

export const sameTeam = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const summarize = (m: Match): MatchSummary => ({
  id: m.id,
  date: m.date,
  team: m.team,
  opponent: m.opponent,
  updatedAt: m.updatedAt,
  sets: finalScores(m),
  actionCount: {
    us: m.actions.filter((a) => a.side === 'us' && skillDef(a.type)).length,
    them: m.actions.filter((a) => a.side === 'them' && skillDef(a.type)).length,
  },
})

export const INVALID_MATCH = 'This file is not a valid VolleySis match.'

/** Checks a match received from a file. Throws `INVALID_MATCH`, with the reason as its cause. */
export function validateMatch(x: unknown): Match {
  const reject = (cause: string): never => {
    throw new Error(INVALID_MATCH, { cause })
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const isText = (v: unknown, max = 200) => typeof v === 'string' && v.length <= max
  const isNumber = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const isId = (v: unknown) => typeof v === 'string' && /^[\w-]{4,64}$/.test(v)

  if (!isObject(x)) return reject('content')
  if (!isId(x.id)) reject('id')
  if (!isText(x.date, 10) || !isText(x.team) || !isText(x.opponent)) reject('header')
  if (!isNumber(x.version, 0, 1e9)) reject('version')
  const s = x.settings
  if (
    !isObject(s) ||
    !isNumber(s.setPoints, 1, 99) ||
    !isNumber(s.lastSetPoints, 1, 99) ||
    !isNumber(s.maxSets, 1, 9) ||
    !isNumber(s.before, 0, 60) ||
    !isNumber(s.after, 0, 60)
  )
    reject('settings')
  if (typeof x.withScore !== 'boolean') reject('score')
  if (x.results !== undefined) {
    if (!isObject(x.results)) return reject('results')
    for (const [set, l] of Object.entries(x.results))
      if (!/^[1-9]$/.test(set) || !Array.isArray(l) || l.length !== 2 || !l.every((n) => Number.isInteger(n) && isNumber(n, 0, 99))) reject('result')
  }
  if (!Array.isArray(x.videos) || x.videos.length > 20) return reject('videos')
  for (const v of x.videos)
    if (!isObject(v) || !isId(v.id) || !isText(v.name, 500) || !isNumber(v.size, 0, 1e15) || !isNumber(v.set, 1, 9)) reject('video')
  const roster = (l: unknown) => {
    const ids = new Set<unknown>([null])
    if (!Array.isArray(l) || l.length > 60) return reject('roster')
    for (const p of l) {
      if (!isObject(p) || !isId(p.id) || !isNumber(p.number, 0, 999) || !isText(p.name) || !isText(p.position)) reject('player')
      ids.add(p.id)
    }
    return ids
  }
  const ids = { us: roster(x.players), them: roster(x.opponentPlayers) }
  if (x.lineups !== undefined) {
    if (!isObject(x.lineups)) return reject('lineups')
    for (const [set, l] of Object.entries(x.lineups))
      if (!/^[1-9]$/.test(set) || !Array.isArray(l) || !l.every((p) => p !== null && ids.us.has(p))) reject('lineup')
  }
  if (x.rotations !== undefined) {
    if (!isObject(x.rotations)) return reject('rotations')
    for (const [set, r] of Object.entries(x.rotations)) {
      if (!/^[1-9]$/.test(set) || !isObject(r) || (r.server !== 'us' && r.server !== 'them')) return reject('rotation')
      const six = r.us
      if (six !== undefined && !(Array.isArray(six) && six.length === 6 && new Set(six).size === 6 && six.every((p) => p !== null && ids.us.has(p))))
        reject('starting six')
      if (r.setter !== undefined && !ids.us.has(r.setter)) reject('setter')
      if (r.them !== undefined && !(Number.isInteger(r.them) && isNumber(r.them, 1, 6))) reject('opponent rotation')
    }
  }
  if (x.clipFiles !== undefined) {
    if (!isObject(x.clipFiles)) return reject('clips')
    for (const [action, f] of Object.entries(x.clipFiles))
      if (!isId(action) || !isObject(f) || !isText(f.name) || !/^[^\\/]+\.mp4$/.test(f.name as string) || !isNumber(f.start, 0, 1e6) || !isNumber(f.end, 0, 1e6)) reject('clip')
  }
  const isPoint = (v: unknown) =>
    v === undefined || (Array.isArray(v) && v.length === 2 && v.every((n) => isNumber(n, -10, 30)))
  if (!Array.isArray(x.actions) || x.actions.length > 20_000) return reject('actions')
  for (const a of x.actions) {
    if (!isObject(a) || !isId(a.id) || !isNumber(a.t, 0, 1e6) || !isNumber(a.set, 1, 9)) return reject('action')
    if (a.side !== 'us' && a.side !== 'them') return reject('side')
    if (!isPoint(a.from) || !isPoint(a.to)) return reject('path')
    if (a.video !== undefined && !(Number.isInteger(a.video) && isNumber(a.video, 0, 19))) return reject('action video')
    if (a.zone !== undefined && !isNumber(a.zone, 1, 6)) return reject('zone')
    if (a.style !== undefined && !isText(a.style, 40)) return reject('style')
    const skill = SKILLS.find((d) => d.id === a.type)
    const correct = skill
      ? ids[a.side].has(a.playerId) && skill.results.some((d) => d.code === a.result)
      : a.type === 'substitution'
        ? a.side === 'us' && [a.playerId, a.outId].every((p) => typeof p === 'string' && ids.us.has(p))
        : EVENTS.some((e) => e.id === a.type)
    if (!correct) reject('action content')
    if (a.forcedPoint !== undefined && !['us', 'them', 'none'].includes(a.forcedPoint as string)) reject('point')
  }
  return x as unknown as Match
}
