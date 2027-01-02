import { expect, it } from 'vitest'
import { EMPTY_DRAFT, finish, pointAt, pressKey, type Draft, type Effect } from '../../src/lib/entry.ts'
import type { Side } from '../../src/lib/model.ts'

const roster = (...numbers: number[]) => numbers.map((number) => ({ id: `j-${number}`, number, name: '', position: '' }))
const players = roster(1, 7, 12)
// On an AZERTY keyboard, the "7" key without Shift gives "è".
const AZERTY: Record<string, string> = { 1: '&', 2: 'é', 4: "'", 5: '(', 7: 'è', 9: 'ç' }
function type(keys: string, side: Side = 'us', bench = roster()): Effect | null {
  let t = 10
  let d: Draft = EMPTY_DRAFT
  let e: Effect | null = null
  for (const c of keys) {
    e = pressKey(d, /\d/.test(c) ? { key: AZERTY[c] ?? c, code: `Digit${c}` } : { key: c, code: 'Key?' }, t++, players, side, bench)
    if (e?.kind === 'draft') d = e.draft
  }
  return e
}

it('records an action with three keys, at the time of the first one', () => {
  expect(type('7a4')).toEqual({ kind: 'action', t: 10, action: { type: 'attack', number: 7, result: '++' } })
  expect(type('12s-')).toMatchObject({ action: { type: 'serve', number: 12, result: '-' } })
  expect(type('1p2')).toMatchObject({ action: { type: 'setting', result: 'B+' } })
})
it('records a point without a player, only when the score is followed', () => {
  expect(type('f')).toMatchObject({ action: { type: 'opponent_error' } })
  expect(pressKey(EMPTY_DRAFT, { key: 'f', code: 'KeyF' }, 1, players, 'us', [], false)).toBeNull()
})
it('corrects a mistyped number or skill', () => {
  expect(type('17a1')).toMatchObject({ action: { number: 7 } })
  expect(type('7sa1')).toMatchObject({ action: { type: 'attack' } })
})
it('explains what is missing', () => {
  for (const x of ['9', 'a', '7a9']) expect(type(x)).toMatchObject({ kind: 'error' })
})
it('accepts an opponent who is new or has no number', () => {
  expect(type('23a4', 'them')).toMatchObject({ action: { number: 23 } })
  expect(type('a4', 'them')).toMatchObject({ action: { number: null } })
})
it('accepts the dash of an AZERTY keyboard', () => {
  const d: Draft = { number: '7', skill: 'attack', t: 3 }
  expect(pressKey(d, { key: '-', code: 'Digit6' }, 5, players, 'us')).toMatchObject({ t: 3, action: { result: '-' } })
})
it('keeps the start and the end', () => {
  const d = pointAt(pointAt({ number: '6', skill: 'attack', t: 3 }, [8, 7], 4), [2, 15], 5)
  expect(finish(d, '++', 9)).toMatchObject({ t: 3, action: { from: [8, 7], to: [2, 15] } })
  expect(pointAt(d, [1, 1], 6)).toMatchObject({ from: [1, 1], to: undefined })
})
it('recognises a serve from where the ball starts, and keeps the path when the skill changes', () => {
  expect(pointAt(EMPTY_DRAFT, [2, -1], 7)).toMatchObject({ skill: 'serve', t: 7 })
  expect(pointAt(EMPTY_DRAFT, [8, 7.5], 7).skill).toBe('attack')
  // A skill already chosen is never replaced.
  expect(pointAt({ number: '', skill: 'serve', t: 1 }, [8, 7.5], 7).skill).toBe('serve')
  const e = pressKey(pointAt(pointAt(EMPTY_DRAFT, [4, 5], 7), [2, 15], 8), { key: 's', code: 'KeyS' }, 9, [], 'them')
  expect(e).toMatchObject({ draft: { skill: 'serve', from: [4, 5], to: [2, 15] } })
})
it('records a substitution, by itself when the number is not ambiguous', () => {
  expect(type('7c12')).toEqual({ kind: 'action', t: 10, action: { type: 'substitution', incoming: 12, outgoing: 7 } })
  expect(type('7c1')).toMatchObject({ kind: 'draft', draft: { incoming: '1' } })
  const d: Draft = { number: '7', skill: null, t: 3, incoming: '1' }
  expect(pressKey(d, { key: 'Enter', code: 'Enter' }, 5, players, 'us')).toMatchObject({ action: { incoming: 1, outgoing: 7 } })
  expect(type('12c7')).toMatchObject({ action: { incoming: 7, outgoing: 12 } })
  expect(type('c')).toMatchObject({ kind: 'error' })
})
it('only lets the substitutes come in through a substitution', () => {
  const bench = roster(5, 14)
  expect(type('5', 'us', bench)).toMatchObject({ kind: 'error', params: { number: '5' } })
  expect(type('14', 'us', bench)).toMatchObject({ kind: 'error', params: { number: '14' } })
  expect(type('7c5', 'us', bench)).toMatchObject({ action: { incoming: 5, outgoing: 7 } })
  // Someone already on the court cannot come in.
  expect(type('7c2', 'us', bench)).toMatchObject({ kind: 'error' })
})
