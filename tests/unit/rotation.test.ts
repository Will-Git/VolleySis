import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, validateMatch, type Action, type Match, type SetStart } from '../../src/lib/model.ts'
import { byRotation, firstServer, followSet, formationAt, rallies } from '../../src/lib/rotation.ts'
import { sampleMatch } from '../../src/lib/sample.ts'

const NUMBERS = [1, 2, 3, 4, 5, 6, 7]
const id = (n: number) => `player-${n}`

/** Actions 20 s apart, such as "us" (our point), "them", "s2" (serve by 2), "S" (their serve), "r1", "7>3" (7 comes in for 3). */
function match(text: string, start?: Partial<SetStart>, set = 1): Match {
  const actions = text.split(' ').filter(Boolean).map((x, i): Action => {
    const a: Action = { id: `action-${i}`, t: i * 20, set, type: 'opponent_error', side: 'us', playerId: null, result: null }
    if (x === 'us') return a
    if (x === 'them') return { ...a, type: 'opponent_point' }
    if (x === 'S') return { ...a, type: 'serve', side: 'them', result: '0' }
    if (x.includes('>')) return { ...a, type: 'substitution', playerId: id(+x[0]), outId: id(+x[2]) }
    return { ...a, type: x[0] === 's' ? 'serve' : 'reception', playerId: id(+x[1]), result: x[0] === 's' ? '0' : '+' }
  })
  return {
    id: 'match-1', version: 0, updatedAt: '', date: '2026-01-10', team: 'A', opponent: 'B', opponentPlayers: [], actions, settings: DEFAULT_SETTINGS, videos: [], withScore: true,
    players: NUMBERS.map((n) => ({ id: id(n), number: n, name: '', position: n === 1 ? 'setter' : '' })),
    ...(start && { rotations: { [set]: { server: 'us', us: NUMBERS.slice(0, 6).map(id), them: 1, ...start } } }),
  }
}
const last = (m: Match) => followSet(m, 1).at(-1)!.after
const names = (m: Match) => [last(m).us, last(m).them, last(m).serving]

describe('rotations', () => {
  it('turn when a team wins a rally on the serve of the other one', () => {
    expect(names(match('us us', {}))).toEqual([1, 1, 'us'])
    expect(names(match('them', {}))).toEqual([1, 6, 'them'])
    expect(names(match('them them us', {}))).toEqual([6, 6, 'us'])
    expect(last(match('them us', {})).six![0]).toBe(id(2))
  })
  it('come back to the start after six side-outs', () => {
    expect(names(match('them us '.repeat(6), {}))).toEqual([1, 1, 'us'])
  })
  it('follow our server when a point was forgotten', () => {
    expect(names(match('us s3', {}))).toEqual([5, 1, 'us'])
    expect(names(match('us S', {}))).toEqual([1, 6, 'them'])
    // The reception tells it too, but only at the start of a rally.
    expect(names(match('us r4', {}))).toEqual([1, 6, 'them'])
    expect(names(match('us s1 r4', {}))).toEqual([1, 1, 'us'])
  })
  it('trust the first recorded serve rather than the side chosen for it', () => {
    expect(names(match('S', {}))).toEqual([1, 1, 'them'])
  })
  it('give the place of the player going out to the substitute', () => {
    const m = match('7>3 them us them us', {})
    expect(last(m).six).toEqual([7, 4, 5, 6, 1, 2].map(id))
    expect(last(m).us).toBe(5)
    // The setter goes out: the rotation keeps its name.
    expect(names(match('7>1 them us', {}))).toEqual([6, 6, 'us'])
  })
  it('are unknown without starting positions, and match without them stay readable', () => {
    const m = match('s1 us them')
    expect(validateMatch(m)).toBe(m)
    expect(formationAt(m, 1, { t: 100 })).toBe(null)
    expect(rallies(m).map((r) => r.formation.us)).toEqual([null, null])
  })
  it('are not shown when the score is not followed', () => {
    const m = { ...match('us them', {}), withScore: false }
    expect(formationAt(m, 1, { t: 100 })).toBe(null)
    expect(rallies(m)).toEqual([])
  })
  it('are known before the first action', () => {
    expect(formationAt(match('us', {}), 1, { t: -1 })).toMatchObject({ us: 1, them: 1, serving: 'us' })
  })
  it('take the chosen setter', () => {
    expect(last(match('us', { setter: id(4) })).us).toBe(4)
    expect(last(match('us', { us: undefined })).us).toBe(null)
  })
  it('guess who serves first', () => {
    expect(firstServer(match('S us'), 1)).toBe('them')
    expect(firstServer(match('us'), 1)).toBe('us')
    expect(firstServer(match('S us'), 2)).toBe('us')
    expect(firstServer(match('us', { server: 'them' }), 3)).toBe('them')
  })
  it('count every point once', () => {
    const m = match('us them us', {})
    const [p1, , , , , p6] = byRotation(rallies(m), 'us')
    expect([p1.won.length, p1.lost.length, p6.won.length]).toEqual([2, 1, 0])
    const sample = sampleMatch('sample')
    const all = rallies(sample)
    for (const side of ['us', 'them'] as const) expect(byRotation(all, side).reduce((n, l) => n + l.won.length + l.lost.length, 0)).toBe(all.length)
  })
  it('agree with the servers of the sample match', () => {
    const sample = sampleMatch('sample')
    for (const set of Object.keys(sample.rotations!).map(Number)) {
      const silent = { ...sample, actions: sample.actions.map((a): Action => (a.type === 'serve' && a.side === 'us' ? { ...a, playerId: 'unknown' } : a)) }
      const servers = followSet(sample, set).filter((s) => s.action.type === 'serve' && s.action.side === 'us').map((s) => s.action.playerId)
      expect(followSet(silent, set).filter((s) => s.action.type === 'serve' && s.action.side === 'us').map((s) => s.during.six![0])).toEqual(servers)
    }
  })
  it('refuse incorrect starting positions', () => {
    for (const x of [{ us: [id(1)] }, { us: [1, 1, 2, 3, 4, 5].map(id) }, { them: 7 }, { setter: 'nobody' }])
      expect(() => validateMatch(match('us', x as Partial<SetStart>))).toThrow()
    expect(() => validateMatch(match('us', {}))).not.toThrow()
  })
})
