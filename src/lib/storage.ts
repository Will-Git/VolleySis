// Matches live in the browser database, and in the folder chosen by the person as soon as it is open. Nothing else is contacted.
import { folderHandle, idb } from './database.ts'
import { MATCH_FILE, MatchFolder } from './folder.ts'
import { upgradeMatch } from './legacy.ts'
import { summarize, type Match } from './model.ts'

export { videoFiles } from './database.ts'

/** The match was changed by another tab since it was read. */
export class ConflictError extends Error {}

// --- Folder

export interface FolderStatus {
  /** `locked`: the browser asks for the person's agreement again. `failed`: a file could not be written. */
  state: 'unsupported' | 'none' | 'locked' | 'open' | 'failed'
  name: string
  /** Sub-folders whose match cannot be read. */
  unreadable: string[]
}
// Not yet part of the TypeScript library.
type Permission = Record<'queryPermission' | 'requestPermission', (o: { mode: 'readwrite' }) => Promise<PermissionState>>
type Picker = (o: object) => Promise<FileSystemDirectoryHandle>
const picker = () => (globalThis as { showDirectoryPicker?: Picker }).showDirectoryPicker

let status: FolderStatus = { state: picker() ? 'none' : 'unsupported', name: '', unreadable: [] }
let folder: MatchFolder | null = null
let known: FileSystemDirectoryHandle | undefined
const listeners = new Set<() => void>()
function change(s: Partial<FolderStatus>) {
  status = { ...status, ...s }
  for (const f of listeners) f()
}

const stored = async () => (await idb<unknown[]>('matches', 'readonly', (s) => s.getAll())).map(upgradeMatch)

/** Brings the folder and the browser to the same matches: the most recent version of each one wins. */
async function synchronize(f: MatchFolder) {
  const { matches: there, unreadable } = await f.readAll()
  const here = new Map((await stored()).map((m) => [m.id, m]))
  for (const m of there) {
    const mine = here.get(m.id)
    if (!mine || mine.updatedAt < m.updatedAt) await idb('matches', 'readwrite', (s) => s.put(m))
    if (!mine || mine.updatedAt <= m.updatedAt) here.delete(m.id)
  }
  for (const m of here.values()) await f.save(m)
  return unreadable
}
async function open(h: FileSystemDirectoryHandle) {
  const f = new MatchFolder(h)
  try {
    const unreadable = await synchronize(f)
    folder = f
    change({ state: 'open', name: h.name, unreadable })
  } catch (e) {
    folder = null
    change({ state: 'failed', name: h.name })
    throw new Error('This folder cannot be used. Check that it still exists and that it can be changed.', { cause: e })
  }
}
const start = (async () => {
  if (status.state === 'unsupported') return
  known = await folderHandle.read()
  if (!known) return
  change({ state: 'locked', name: known.name })
  if ((await (known as unknown as Permission).queryPermission({ mode: 'readwrite' })) === 'granted') await open(known)
})().catch(() => {})

const cancelled = (e: unknown) => (e as Error).name === 'AbortError'
export const library = {
  status: () => status,
  subscribe: (f: () => void) => {
    listeners.add(f)
    return () => void listeners.delete(f)
  },
  /** Must follow a click. Returns false when the person gives up. */
  choose: async (): Promise<boolean> => {
    let h: FileSystemDirectoryHandle
    try {
      h = await picker()!({ id: 'volleysis', mode: 'readwrite', startIn: 'documents' })
    } catch (e) {
      if (cancelled(e)) return false
      throw e
    }
    if (await h.getFileHandle(MATCH_FILE).then(() => true, () => false))
      throw new Error('This is the folder of a single match. Choose the one that contains it.')
    await open(h)
    known = h
    await folderHandle.remember(h)
    return true
  },
  /** Must follow a click: the browser asks again after a restart. */
  unlock: async (): Promise<boolean> => {
    if (!known) return library.choose()
    if ((await (known as unknown as Permission).requestPermission({ mode: 'readwrite' })) !== 'granted') return false
    await open(known)
    return true
  },
}

export const clipFiles = {
  save: async (m: Match, name: string, clip: Blob) => {
    if (!folder) throw new Error('Open the folder first.')
    await folder.saveClip(m, name, clip)
  },
  remove: async (m: Match, name: string) => void (await folder?.removeFile(m.id, name)),
  /** A clip, or a video the person put next to the match. */
  read: async (matchId: string, name: string) => folder?.readFile(matchId, name).catch(() => undefined),
}

// --- Matches

async function toFolder(m: Match) {
  if (!folder) return
  try {
    await folder.save(m)
    if (status.state !== 'open') change({ state: 'open' })
  } catch {
    // The browser keeps the match: it reaches the folder with the next change, or when the folder is opened again.
    change({ state: 'failed' })
  }
}

export const matches = {
  list: async () => {
    await start
    return (await stored()).map(summarize)
  },
  read: async (id: string) => {
    await start
    const m = await idb<Match | undefined>('matches', 'readonly', (s) => s.get(id))
    if (!m) throw new Error('This match does not exist.')
    return upgradeMatch(m)
  },
  save: async (m: Match) => {
    const stored = await idb<Match | undefined>('matches', 'readonly', (s) => s.get(m.id))
    if (stored && stored.version !== m.version) throw new ConflictError('This match was changed elsewhere.')
    const next = { ...m, version: m.version + 1, updatedAt: new Date().toISOString() }
    await idb('matches', 'readwrite', (s) => s.put(next))
    await toFolder(next)
    return { version: next.version, updatedAt: next.updatedAt }
  },
  remove: async (id: string) => {
    // It would come back from the folder.
    if (status.state === 'locked' || status.state === 'failed') throw new Error('Open the folder before deleting a match.')
    const m = await matches.read(id)
    await folder?.remove(m)
    await idb('matches', 'readwrite', (s) => s.delete(id))
  },
}
