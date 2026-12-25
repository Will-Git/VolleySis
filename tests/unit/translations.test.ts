import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { fr } from '../../src/i18n/fr.ts'
import { EVENTS, INVALID_MATCH, POSITIONS, SKILLS, STYLES } from '../../src/lib/model.ts'

const sources = ['src', 'server']
  .flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).map((f) => path.join(d, f)))
  .filter((f) => /\.tsx?$/.test(f) && !f.includes('i18n'))
  .map((f) => readFileSync(f, 'utf8'))
const find = (pattern: RegExp) => sources.flatMap((s) => [...s.matchAll(pattern)].map((m) => m[1]))

it('has a French text for every text of the interface', () => {
  const texts = [
    ...find(/\bt\(\s*'([^']+)'/g),
    // t(condition ? 'a' : 'b')
    ...find(/\? t\('([^']+)'\)/g),
    ...SKILLS.flatMap((s) => [s.label, ...s.results.map((r) => r.label)]),
    ...Object.values(STYLES).flat().map((s) => s.label),
    ...EVENTS.map((e) => e.label),
    ...POSITIONS.flatMap((p) => [p.label, p.plural]),
    ...['Out', 'Net', 'Success', 'Avg. /3', 'B-', 'B+', 'H-', 'H+', 'Saved', 'Saving…', 'Not saved, trying again…', 'Changed elsewhere', INVALID_MATCH],
  ]
  expect(texts.length).toBeGreaterThan(200)
  expect([...new Set(texts)].filter((x) => typeof fr[x] !== 'string')).toEqual([])
})

it('has the plural forms of every text with a number', () => {
  const texts = find(/\btn\([^']*'[^']+',\s*'([^']+)'/g)
  expect(texts.length).toBeGreaterThan(5)
  expect([...new Set(texts)].filter((x) => fr[x]?.length !== 2)).toEqual([])
})

it('has a French text for every error', () => {
  const texts = [
    ...find(/(?:new \w*(?:Error|Refusal)|\berror)\((?:\d+, )?'([^']+\.)'/g),
    ...find(/error\(.*\? '([^']+)' :/g),
    ...find(/^const [A-Z_]+ = '([A-Z][^']+\.)'/gm),
  ]
  expect(texts.length).toBeGreaterThan(30)
  expect([...new Set(texts)].filter((x) => !(x in fr))).toEqual([])
})

it('keeps the parameters in every translation', () => {
  const names = (s: string) => [...new Set(s.match(/\{\w+\}/g))].sort()
  for (const [text, translated] of Object.entries(fr))
    for (const form of [translated].flat()) expect(names(form), text).toEqual(names(text))
})
