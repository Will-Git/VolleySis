// Files of the folder chosen by the person: one sub-folder per match, with `match.json` and its clips.
import { upgradeMatch } from './legacy.ts'
import { validateMatch, type Match } from './model.ts'

export const MATCH_FILE = 'match.json'
type Directory = FileSystemDirectoryHandle

/** Name accepted by Windows, macOS and Linux. */
export const safeName = (s: string) =>
  s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').slice(0, 120).replace(/^[. ]+|[. ]+$/g, '') || 'match'

const missing = (e: unknown): undefined => {
  if ((e as Error).name === 'NotFoundError') return undefined
  throw e
}
async function write(d: Directory, name: string, content: Blob | string) {
  const w = await (await d.getFileHandle(name, { create: true })).createWritable()
  try {
    await w.write(content)
    // The previous file is only replaced here: an interruption leaves it intact.
    await w.close()
  } catch (e) {
    await w.abort().catch(() => {})
    throw e
  }
}

export class MatchFolder {
  readonly root: Directory
  private readonly places = new Map<string, Directory>()
  constructor(root: Directory) {
    this.root = root
  }

  /** Reads every match. A file that cannot be read is counted and left alone. */
  async readAll(): Promise<{ matches: Match[]; unreadable: string[] }> {
    const found: Match[] = []
    const unreadable: string[] = []
    this.places.clear()
    for await (const entry of this.root.values()) {
      if (entry.kind !== 'directory') continue
      const file = await entry.getFileHandle(MATCH_FILE).catch(() => null)
      if (!file) continue
      try {
        const m = validateMatch(upgradeMatch(JSON.parse(await (await file.getFile()).text())))
        const twin = found.findIndex((x) => x.id === m.id)
        // A folder copied by hand: the most recent one counts.
        if (twin >= 0 && found[twin].updatedAt >= m.updatedAt) continue
        if (twin >= 0) found.splice(twin, 1)
        found.push(m)
        this.places.set(m.id, entry)
      } catch {
        unreadable.push(entry.name)
      }
    }
    return { matches: found, unreadable }
  }

  /** The folder of a match keeps the name it was given first. */
  private async place(m: Match): Promise<Directory> {
    const known = this.places.get(m.id)
    if (known) return known
    const base = safeName(`${m.date} ${m.team} - ${m.opponent}`)
    for (let n = 1; ; n++) {
      const name = n > 1 ? `${base} (${n})` : base
      const taken = await this.root.getDirectoryHandle(name).catch(missing)
      if (taken) continue
      const d = await this.root.getDirectoryHandle(name, { create: true })
      this.places.set(m.id, d)
      return d
    }
  }

  async save(m: Match) {
    await write(await this.place(m), MATCH_FILE, JSON.stringify(m))
  }
  async saveClip(m: Match, name: string, clip: Blob) {
    await write(await this.place(m), name, clip)
  }
  async readFile(matchId: string, name: string): Promise<File | undefined> {
    const h = await this.places.get(matchId)?.getFileHandle(name).catch(() => undefined)
    return h?.getFile()
  }
  async removeFile(matchId: string, name: string) {
    await this.places.get(matchId)?.removeEntry(name).catch(missing)
  }
  /** Deletes what VolleySis wrote. A video the person put there stays, and so does its folder. */
  async remove(m: Match) {
    const d = this.places.get(m.id)
    if (!d) return
    for (const f of Object.values(m.clipFiles ?? {})) await this.removeFile(m.id, f.name)
    await this.removeFile(m.id, MATCH_FILE)
    this.places.delete(m.id)
    await this.root.removeEntry(d.name).catch(() => {})
  }
}
