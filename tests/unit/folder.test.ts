import { beforeEach, describe, expect, it } from 'vitest'
import { MATCH_FILE, MatchFolder, safeName } from '../../src/lib/folder.ts'
import type { Match } from '../../src/lib/model.ts'
import { sampleMatch } from '../../src/lib/sample.ts'

/** The part of a browser folder that the application uses, in memory. */
class FakeFolder {
  readonly kind = 'directory'
  readonly entries = new Map<string, FakeFolder | FakeFile>()
  readonly name: string
  constructor(name = 'root') {
    this.name = name
  }
  private get(name: string, kind: string, make: () => FakeFolder | FakeFile, create?: boolean) {
    if (create && !this.entries.has(name)) this.entries.set(name, make())
    const e = this.entries.get(name)
    if (!e) throw new DOMException(name, 'NotFoundError')
    if (e.kind !== kind) throw new DOMException(name, 'TypeMismatchError')
    return e
  }
  async getDirectoryHandle(name: string, o?: { create: boolean }) { return this.get(name, 'directory', () => new FakeFolder(name), o?.create) }
  async getFileHandle(name: string, o?: { create: boolean }) { return this.get(name, 'file', () => new FakeFile(name), o?.create) }
  async *values() { yield* this.entries.values() }
  async removeEntry(name: string) {
    const e = this.entries.get(name)
    if (!e) throw new DOMException(name, 'NotFoundError')
    if (e instanceof FakeFolder && e.entries.size) throw new DOMException(name, 'InvalidModificationError')
    this.entries.delete(name)
  }
}
class FakeFile {
  readonly kind = 'file'
  readonly name: string
  content: Blob | string = ''
  constructor(name: string) {
    this.name = name
  }
  async getFile() { return new File([this.content], this.name) }
  async createWritable() {
    let next: Blob | string = ''
    return { write: async (x: Blob | string) => void (next = x), close: async () => void (this.content = next), abort: async () => {} }
  }
}

const open = (root: FakeFolder) => new MatchFolder(root as unknown as FileSystemDirectoryHandle)
const match = (id: string, x: Partial<Match> = {}): Match => ({ ...sampleMatch(id), date: '2026-01-10', team: 'A', opponent: 'B', updatedAt: '2026-01-10', ...x })
let root: FakeFolder
beforeEach(() => void (root = new FakeFolder()))
const child = (name: string) => root.entries.get(name) as FakeFolder

describe('folder of the matches', () => {
  it('gives each match its own folder, and reads them all again', async () => {
    const f = open(root)
    await f.save(match('match-1'))
    await f.save(match('match-2'))
    await f.save(match('match-1', { opponent: 'Renamed' }))
    expect([...root.entries.keys()]).toEqual(['2026-01-10 A - B', '2026-01-10 A - B (2)'])
    const { matches, unreadable } = await open(root).readAll()
    expect(matches.map((m) => [m.id, m.opponent])).toEqual([['match-1', 'Renamed'], ['match-2', 'B']])
    expect(unreadable).toEqual([])
  })
  it('keeps using the folder of a match that was opened from it', async () => {
    await open(root).save(match('match-1'))
    const f = open(root)
    await f.readAll()
    await f.save(match('match-1', { opponent: 'C' }))
    expect(root.entries.size).toBe(1)
  })
  it('never overwrites a match it cannot read', async () => {
    await open(root).save(match('match-1'))
    ;(child('2026-01-10 A - B').entries.get(MATCH_FILE) as FakeFile).content = 'broken'
    const f = open(root)
    expect((await f.readAll()).unreadable).toEqual(['2026-01-10 A - B'])
    await f.save(match('match-1'))
    expect([...root.entries.keys()]).toEqual(['2026-01-10 A - B', '2026-01-10 A - B (2)'])
  })
  it('takes the most recent of two copies', async () => {
    const f = open(root)
    await f.save(match('match-1', { updatedAt: '2026-01-10' }))
    await open(root).save(match('match-1', { updatedAt: '2026-01-12' }))
    expect((await open(root).readAll()).matches.map((m) => m.updatedAt)).toEqual(['2026-01-12'])
  })
  it('deletes its own files only', async () => {
    const f = open(root)
    const m = match('match-1', { clipFiles: { 'act-1': { name: 'clip.mp4', start: 0, end: 8 } } })
    await f.save(m)
    await f.saveClip(m, 'clip.mp4', new Blob(['x']))
    expect(await (await f.readFile(m.id, 'clip.mp4'))!.text()).toBe('x')
    await child('2026-01-10 A - B').getFileHandle('whole match.mp4', { create: true })
    await f.remove(m)
    expect([...child('2026-01-10 A - B').entries.keys()]).toEqual(['whole match.mp4'])
    const n = match('match-2', { opponent: 'C' })
    await f.save(n)
    await f.remove(n)
    expect(root.entries.size).toBe(1)
  })
  it('makes names every system accepts', () => {
    expect(safeName('2026-01-10 A/B: "C" - D?.')).toBe('2026-01-10 A-B- -C- - D-')
    expect(safeName(' ... ')).toBe('match')
  })
})
