import { describe, expect, it } from 'vitest'
import { cell, encode, toDataVolley, zoneOf9 } from '../../src/lib/datavolley.ts'
import { DEFAULT_SETTINGS, countedPoints, finalScores, type Action, type Match } from '../../src/lib/model.ts'
import { sampleMatch } from '../../src/lib/sample.ts'

const section = (file: string, name: string) => file.split(`[${name}]\r\n`)[1].split('\r\n[')[0].split('\r\n').filter(Boolean)
const scout = (m: Match) => section(toDataVolley(m), '3SCOUT')
const codes = (m: Match) => scout(m).map((l) => l.split(';')[0])

const player = (n: number, position = '') => ({ id: `p-${n}00`, number: n, name: `Name ${n}`, position })
const match = (actions: Partial<Action>[], x: Partial<Match> = {}): Match => ({
  id: 'match-1', version: 0, updatedAt: '', date: '2026-01-10', team: 'A;B', opponent: 'C', settings: DEFAULT_SETTINGS, videos: [], withScore: true,
  players: [1, 2, 3, 4, 5, 6, 7].map((n) => player(n, n === 1 ? 'setter' : '')), opponentPlayers: [player(8)],
  actions: actions.map((a, i) => ({ id: `act-${i}`, t: i * 20, set: 1, side: 'us', type: 'attack', playerId: null, result: null, ...a })),
  rotations: { 1: { server: 'us', us: [1, 2, 3, 4, 5, 6].map((n) => `p-${n}00`), them: 3 } },
  ...x,
})

describe('DataVolley export', () => {
  const sample = sampleMatch('sample')
  const file = toDataVolley(sample)

  it('has every section, in order', () => {
    expect([...file.matchAll(/^\[([\w-]+)\]/gm)].map((m) => m[1])).toEqual([
      '3DATAVOLLEYSCOUT', '3MATCH', '3TEAMS', '3MORE', '3COMMENTS', '3SET', '3PLAYERS-H', '3PLAYERS-V', '3ATTACKCOMBINATION', '3SETTERCALL', '3WINNINGSYMBOLS', '3RESERVE', '3VIDEO', '3SCOUT',
    ])
  })
  it('keeps every action, point and score', () => {
    const lines = scout(sample)
    for (const l of lines) expect(l.split(';').length, l).toBe(27)
    const count = (r: RegExp) => lines.filter((l) => r.test(l)).length
    const recorded = (type: Action['type'], side = 'us') => sample.actions.filter((a) => a.type === type && a.side === side).length
    for (const [letter, type] of [['R', 'reception'], ['E', 'setting'], ['A', 'attack'], ['B', 'block'], ['D', 'dig'], ['S', 'serve']] as const)
      expect(count(new RegExp(`^\\*\\d\\d${letter}`)), type).toBe(recorded(type))
    expect(count(/^[*a]p\d\d:\d\d/)).toBe(countedPoints(sample).size)
    expect(section(file, '3SET').slice(0, finalScores(sample).length).map((l) => l.split(';')[4])).toEqual(finalScores(sample).map((s) => `${s.us}-${s.them}`))
    expect(count(/^\*\*\dset/)).toBe(finalScores(sample).length)
  })
  it('puts the server in position 1 on every serve', () => {
    for (const l of scout(sample)) {
      const f = l.split(';')
      if (/^.\d\dS/.test(f[0])) expect(f[f[0][0] === '*' ? 14 : 20], l).toBe(String(Number(f[0].slice(1, 3))))
    }
  })
  it('writes the rally before its point, then the rotation', () => {
    expect(codes(match([
      { type: 'serve', playerId: 'p-100', result: '0' },
      { t: 24, side: 'them', playerId: 'p-800', result: '++', forcedPoint: 'them' },
      { t: 25, type: 'dig', playerId: 'p-200', result: '-' },
      { t: 60, type: 'opponent_error' },
    ]))).toEqual([
      '*P01>LUp', '*z1>LUp', 'az3>LUp', '*01SH-', 'a08AO#', '*02DO=', 'ap00:01', 'az2',
      '*$$&H#', 'a$$&H=', '*p01:01', '*z6',
    ])
  })
  it('writes a substitution of the setter, and the serve told by a reception', () => {
    expect(codes(match([
      { type: 'substitution', playerId: 'p-700', outId: 'p-100' },
      { type: 'reception', playerId: 'p-200', result: '++' },
    ])).slice(3)).toEqual(['*c01:07', '*P07', 'a$$SH-', '*02RH#'])
  })
  it('explains a point added by hand with the action before it', () => {
    expect(codes(match([{ playerId: 'p-200', result: '++' }, { t: 3, type: 'opponent_error' }])).slice(3)).toEqual(['*02AO#', '*p01:00'])
  })
  it('works without any point, for a single team', () => {
    const m = match([{ type: 'reception', playerId: 'p-200', result: '+' }, { type: 'reception', playerId: 'p-300', result: '-' }], { withScore: false, results: { 1: [25, 20] } })
    expect(codes(m).filter((c) => !/P|z/.test(c))).toEqual(['a$$SH-', '*02RH+', 'a$$SH#', '*03RH=', '**1set'])
    expect(section(toDataVolley(m), '3SET')[0]).toContain('25-20')
    expect(section(toDataVolley({ ...m, results: undefined }), '3SET')[0]).not.toMatch(/\d-\d/)
  })
  it('leaves the lineups empty when the rotations are unknown', () => {
    const [line] = scout(match([{ playerId: 'p-200', result: '+' }], { rotations: undefined }))
    expect(line).toBe('*02AO+;;;;;;;00.00.00;1;0;0;1;0;;;;;;;;;;;;;;')
  })
  it('places both teams on the court as each of them sees it', () => {
    // Zone 4 of the opponent, near the net, then our zone 5.
    expect([zoneOf9([8, 7.5], 'them'), zoneOf9([1, 17], 'them')]).toEqual(['4C', '5D'])
    expect([zoneOf9([1, 10.5], 'us'), zoneOf9([8.5, 1], 'us')]).toEqual(['4C', '5D'])
    // The same path from both sides of the court.
    expect(cell([8, 7.5], 'them')).toBe(cell([1, 10.5], 'us'))
    expect(cell([4.5, 9], 'us')).toBe('5151')
  })
  it('keeps the format whatever the names contain', () => {
    expect(section(toDataVolley(match([])), '3TEAMS')[0]).toMatch(/^HOME;A,B;0;/)
    expect([...encode('Zoé Šœ')]).toEqual([0x5a, 0x6f, 0xe9, 0x20, 0x53, 0x6f, 0x65])
  })
})
