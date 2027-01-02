import { describe, expect, it } from 'vitest'
import { destination, zoneCentre, zoneOf } from '../../src/lib/court.ts'
import { upgradeMatch, writePoints } from '../../src/lib/legacy.ts'
import { DEFAULT_SETTINGS, addVideos, changeSet, finalScores, isClipSaved, isSetOver, placeVideo, playersOnCourt, pointOf, removeVideo, scoreText, scores, setAt, setsWon, summarize, validateMatch, type Action } from '../../src/lib/model.ts'
import { sampleMatch } from '../../src/lib/sample.ts'
import { indicator, statistics, efficiency } from '../../src/lib/stats.ts'

let n = 0
/** One action every 20 seconds: as many different rallies. */
const a = (x: Partial<Action> = {}): Action => ({ id: `act${n++}`, t: n * 20, set: 1, side: 'us', type: 'attack', playerId: 'j-07', result: '++', ...x })
const points = (us: number, them: number) => [
  ...Array.from({ length: us }, () => a({ type: 'opponent_error', playerId: null, result: null })),
  ...Array.from({ length: them }, () => a({ type: 'opponent_point', playerId: null, result: null })),
]

describe('points and sets', () => {
  it('only counts the points given by hand', () => {
    expect(pointOf(a())).toBeNull()
    expect(pointOf(a({ forcedPoint: 'us' }))).toBe('us')
    expect(pointOf(a({ type: 'opponent_point' }))).toBe('them')
    expect(pointOf(a({ type: 'opponent_point', forcedPoint: 'none' }))).toBeNull()
    const actions = [a(), ...points(3, 1)]
    expect(scores({ actions, withScore: true })).toEqual([{ set: 1, us: 3, them: 1 }])
    expect(scores({ actions, withScore: false }).map(scoreText)).toEqual([''])
  })
  it('prefers the final scores typed by hand', () => {
    const m = { ...sampleMatch('sample'), actions: [...points(3, 1), a({ set: 2 })], withScore: true, results: { 1: [25, 20], 3: [20, 25] } as Record<string, [number, number]> }
    expect(finalScores(m).map((s) => [s.set, scoreText(s), s.finished])).toEqual([[1, '25–20', true], [2, '', false], [3, '20–25', true]])
  })
  it('keeps the score of the matches recorded when it was automatic', () => {
    const l = [
      a({ t: 10, side: 'them' }),
      a({ t: 11, type: 'dig', result: '-' }),
      a({ t: 14, type: 'serve', result: '++' }),
      a({ t: 15, side: 'them', type: 'reception', result: '-' }),
    ]
    for (const x of l) x.playerId = x.side === 'us' ? sampleMatch('sample').players[0].id : null
    const actions = writePoints(l)
    expect(scores({ actions, withScore: true })).toEqual([{ set: 1, us: 1, them: 1 }])
    const { withScore: _, ...old } = { ...sampleMatch('sample'), actions: l, rotations: undefined }
    const converted = upgradeMatch(old)
    expect(validateMatch(converted)).toMatchObject({ withScore: false, actions })
    expect(upgradeMatch(converted)).toBe(converted)
    expect(upgradeMatch(JSON.parse(JSON.stringify({ ...old, rotations: { 1: { server: 'us', them: 1 } } })))).toMatchObject({ withScore: true })
  })
  it('ends a set with a two-point lead, at 15 for the last one', () => {
    expect(isSetOver({ set: 1, us: 25, them: 24 }, DEFAULT_SETTINGS)).toBe(false)
    expect(isSetOver({ set: 1, us: 26, them: 24 }, DEFAULT_SETTINGS)).toBe(true)
    expect(isSetOver({ set: 5, us: 15, them: 13 }, DEFAULT_SETTINGS)).toBe(true)
  })
  it('stays in the set until told otherwise, then finds the sets again for the other team', () => {
    const s1 = points(25, 10).map((x, i) => ({ ...x, t: i * 20 }))
    const m = { actions: s1, videos: [] }
    expect(setAt({ t: 900 }, m)).toBe(1)
    const both = { ...m, actions: [...s1, a({ t: 1000, set: 2 })] }
    expect(setAt({ t: 690 }, both)).toBe(1)
    // The first serve of set 2 comes before our first action.
    expect(setAt({ t: 998 }, both)).toBe(2)
    expect(setAt({ t: 1500 }, both)).toBe(2)
    expect(setAt({ t: 0 }, { ...m, actions: [] })).toBe(1)
  })
  it('only counts finished sets', () => {
    expect(setsWon([{ set: 1, us: 25, them: 20, finished: true }, { set: 2, us: 3, them: 5, finished: false }])).toBe('1–0')
    expect(setsWon([])).toBe('')
  })
  it('moves the limit between two sets', () => {
    const l = points(4, 0)
    expect(changeSet(l, l[2].id, 2).map((x) => x.set)).toEqual([1, 1, 2, 2])
  })
})

describe('one video per set', () => {
  const empty = { ...sampleMatch('sample'), actions: [] as Action[] }
  const f = (name: string) => ({ id: `id-${name}`, name, size: 1 })
  it('sorts the videos by set, from their name or their order', () => {
    expect(addVideos(empty, [f('Set 2.mp4'), f('Set 1.mp4')]).videos.map((v) => [v.name, v.set])).toEqual([['Set 1.mp4', 1], ['Set 2.mp4', 2]])
    expect(addVideos(empty, [f('IMG_10.mov'), f('IMG_9.mov')]).videos.map((v) => [v.name, v.set])).toEqual([['IMG_9.mov', 1], ['IMG_10.mov', 2]])
  })
  it('keeps every action on its video when another one is inserted before', () => {
    const m = { ...addVideos(empty, [f('Set 2.mp4')]), actions: [a({ t: 5, set: 2 })] }
    const next = addVideos(m, [f('Set 1.mp4')])
    expect(next.actions[0]).toMatchObject({ video: 1, set: 2 })
    expect(removeVideo(next, 'id-Set 1.mp4').actions[0].video).toBeUndefined()
  })
  it('counts and sorts the actions video after video', () => {
    const m = { ...addVideos(empty, [f('Set 1.mp4'), f('Set 2.mp4')]), actions: points(25, 10) }
    expect(setAt({ t: 1e5 }, m)).toBe(1)
    expect(setAt({ t: 3, video: 1 }, m)).toBe(2)
    expect(scores({ withScore: true, actions: [a({ t: 10, forcedPoint: 'us' }), a({ t: 12, video: 1, set: 2, forcedPoint: 'us' })] }).map((s) => s.us)).toEqual([1, 1])
  })
  it('moves the actions along with the set of the video', () => {
    const m = { ...addVideos(empty, [f('a.mp4'), f('b.mp4')]), actions: [a({ video: 1, set: 2 })] }
    expect(placeVideo(m, 'id-b.mp4', 3).actions[0]).toMatchObject({ video: 1, set: 3 })
  })
})

it('follows the substitutions, and goes back to the lineup in the next set', () => {
  const m = sampleMatch('sample')
  const [x, y, z] = m.players.map((p) => p.id)
  const sub = (playerId: string, outId: string, t: number) => a({ type: 'substitution', playerId, outId, result: null, t })
  const played = { ...m, lineups: { 1: [x, y] }, actions: [sub(z, x, 50), sub(x, z, 80)] }
  expect(playersOnCourt(m, 1, { t: 0 })).toHaveLength(7)
  expect(playersOnCourt({ ...m, lineups: undefined }, 1, { t: 0 })).toBeNull()
  expect(playersOnCourt(played, 1, { t: 10 })).toEqual([x, y])
  // The substitute takes the place of the player going out, and gives it back.
  expect(playersOnCourt(played, 1, { t: 60 })).toEqual([z, y])
  expect(playersOnCourt(played, 1, { t: 90 })).toEqual([x, y])
  expect(playersOnCourt(played, 2, { t: 90 })).toEqual([x, y])
  expect(scores(played)).toEqual([{ set: 1, us: 0, them: 0 }])
  expect(validateMatch(played)).toBeTruthy()
})

describe('court', () => {
  it('numbers the zones from the point of view of each team', () => {
    expect(zoneOf([8.5, 8])).toBe(4)
    expect(zoneOf([0.5, 8])).toBe(2)
    expect(zoneOf([0.5, -1])).toBe(1)
    expect(zoneOf([8.5, 17])).toBe(1)
    expect(zoneOf([0.5, 10])).toBe(4)
    for (const z of [1, 2, 3, 4, 5, 6]) expect(zoneOf(zoneCentre(z))).toBe(z)
  })
  it('recognises a ball that is out or in the net', () => {
    expect(destination([9.4, 15])).toBe('Out')
    expect(destination([4, 18.5])).toBe('Out')
    expect(destination([4, 8.7])).toBe('Net')
    expect(destination([4, 15])).toBe(6)
  })
})

describe('statistics', () => {
  const l = (...codes: Action['result'][]) => codes.map((result) => a({ result }))
  it('counts + and ++ for, subtracts -, and leaves the 0 out', () => {
    expect(efficiency(l('++', '+', '+', '-'))).toBe(50)
    expect(efficiency(l('++', '+', '+', '-', '0', '0', '0'))).toBe(50)
    expect(efficiency(l('-', '0'))).toBe(-100)
    expect(efficiency(l('0', '0'))).toBeNull()
  })
  it('shows the sign of the efficiency, and whether it is good or weak', () => {
    expect(indicator(l('++', '+', '0', '-'))).toEqual({ text: '+33 %', verdict: '' })
    expect(indicator(l('-', '-', '+', '0'))).toEqual({ text: '−33 %', verdict: 'weak' })
    expect(indicator(l('+', '+', '+', '-', '0'))).toEqual({ text: '+50 %', verdict: 'good' })
    expect(indicator(l('H+', 'B+', 'H-', 'H+'))).toEqual({ text: '+50 %', verdict: 'good' })
    expect(indicator(l('X', '++'))).toEqual({ text: '0 %', verdict: '' })
    expect(indicator(l('0'))).toEqual({ text: '–', verdict: '' })
    expect(indicator(l('++', '+', '0', '-'))).toEqual({ text: '+33 %', verdict: '' })
    expect(indicator([])).toEqual({ text: '', verdict: '' })
  })
  it('has a valid and complete sample match', () => {
    const m = sampleMatch('sample')
    expect(validateMatch(structuredClone(m))).toBeTruthy()
    expect(scores(m).every((s) => isSetOver(s, m.settings))).toBe(true)
    for (const [side, roster] of [['us', m.players], ['them', m.opponentPlayers]] as const) {
      const { lines, total } = statistics(roster, m.actions, side)
      expect(total.skills.attack.length).toBeGreaterThan(20)
      expect(lines.reduce((s, x) => s + x.skills.attack.length, 0)).toBe(total.skills.attack.length)
    }
  })
})

describe('clips and import', () => {
  const m = { ...sampleMatch('sample'), videos: [{ id: 'vid1', name: 'private.mp4', size: 1, set: 1 }] }
  it('knows when a saved clip no longer matches its action', () => {
    const [x] = m.actions
    const saved = { ...m, clipFiles: { [x.id]: { name: 'a.mp4', start: x.t - 3, end: x.t + 5 } } }
    expect(validateMatch(saved)).toBe(saved)
    expect(isClipSaved(x, saved)).toBe(true)
    expect(isClipSaved({ ...x, t: x.t + 1 }, saved)).toBe(false)
    expect(isClipSaved(x, { ...saved, settings: { ...m.settings, after: 8 } })).toBe(false)
    expect(isClipSaved(x, m)).toBe(false)
    for (const name of ['../a.mp4', 'a\\b.mp4', 'match.json']) expect(() => validateMatch({ ...m, clipFiles: { [x.id]: { name, start: 0, end: 1 } } })).toThrow()
  })
  it('converts the matches of the first trial versions, written in French', () => {
    const second = {
      id: 'match-1', version: 4, modifieLe: '2026-01-02T10:00:00Z', date: '2026-01-02', equipe: 'Nous', adversaire: 'Elles',
      joueurs: [{ id: 'j-07', numero: 7, nom: 'Sacha', poste: 'Ailière' }, { id: 'j-12', numero: 12, nom: '', poste: '' }],
      joueursAdverses: [{ id: 'a-08', numero: 8, nom: '', poste: '' }],
      reglages: { pointsSet: 25, pointsDernierSet: 15, setsMax: 5, avant: 4, apres: 4 },
      videos: [{ id: 'vid1', nom: 'a.mp4', taille: 9, set: 1 }],
      compositions: { 1: ['j-07'] },
      actions: [
        { id: 'act-1', t: 5, set: 1, camp: 'nous', type: 'passe', joueurId: 'j-07', resultat: 'P+', zone: 4, extrait: true },
        { id: 'act-2', t: 9, set: 1, camp: 'eux', type: 'attaque', joueurId: 'a-08', resultat: '++', de: [8, 7], vers: [2, 15], maniere: 'Forte', pointForce: 'aucun' },
        { id: 'act-3', t: 20, video: 1, set: 1, camp: 'nous', type: 'changement', joueurId: 'j-12', sortante: 'j-07', resultat: null },
        { id: 'act-4', t: 30, set: 1, camp: 'nous', type: 'faute_adverse', joueurId: null, resultat: null },
      ],
    }
    const converted = validateMatch(upgradeMatch(second))
    expect(converted).toEqual({
      id: 'match-1', version: 4, updatedAt: '2026-01-02T10:00:00Z', date: '2026-01-02', team: 'Nous', opponent: 'Elles',
      players: [{ id: 'j-07', number: 7, name: 'Sacha', position: 'outside' }, { id: 'j-12', number: 12, name: '', position: '' }],
      opponentPlayers: [{ id: 'a-08', number: 8, name: '', position: '' }],
      settings: { setPoints: 25, lastSetPoints: 15, maxSets: 5, before: 4, after: 4 },
      videos: [{ id: 'vid1', name: 'a.mp4', size: 9, set: 1 }],
      lineups: { 1: ['j-07'] },
      withScore: false,
      actions: [
        { id: 'act-1', t: 5, set: 1, side: 'us', type: 'setting', playerId: 'j-07', result: 'H+', zone: 4, clip: true },
        { id: 'act-2', t: 9, set: 1, side: 'them', type: 'attack', playerId: 'a-08', result: '++', from: [8, 7], to: [2, 15], style: 'hard' },
        { id: 'act-3', t: 20, video: 1, set: 1, side: 'us', type: 'substitution', playerId: 'j-12', outId: 'j-07', result: null },
        { id: 'act-4', t: 30, set: 1, side: 'us', type: 'opponent_error', playerId: null, result: null },
      ],
    })
    expect(upgradeMatch(converted)).toBe(converted)

    const { videos: _, compositions: __, ...first } = second
    const older = validateMatch(upgradeMatch({ ...first, video: { nom: 'match.mp4', taille: 9 } }))
    expect(older.videos).toEqual([{ id: 'video-1', name: 'match.mp4', size: 9, set: 1 }])
    // 4 s before and after were the defaults of the very first version.
    expect(older.settings).toMatchObject({ before: 3, after: 5 })
  })
  it('counts the actions of each team, without the points', () => {
    expect(summarize({ ...m, actions: [a(), a({ side: 'them', playerId: null }), ...points(2, 2)] }).actionCount).toEqual({ us: 1, them: 1 })
  })
  it('refuses an inconsistent file', () => {
    expect(() => validateMatch({ ...m, id: '../x' })).toThrow()
    expect(() => validateMatch({ ...m, players: [] })).toThrow()
    for (const results of [{ 1: [25] }, { 0: [25, 20] }, { 1: [25, -1] }]) expect(() => validateMatch({ ...m, results })).toThrow()
    expect(() => validateMatch({ ...m, actions: [a({ playerId: null, from: [1] as never })] })).toThrow()
    expect(() => validateMatch(null)).toThrow()
  })
})
