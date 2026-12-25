import { FIRST_VIDEO, upgradeMatch } from './legacy.ts'
import { summarize, type AccountSummary, type Match, type MatchSummary, type Share, type ShareContent, type SharedAnalysis, type SharedTeam, type TeamLink } from './model.ts'

declare const __TRIAL__: boolean
/** Trial version: a single HTML file, everything stays in the browser, no sharing. */
export const TRIAL = __TRIAL__

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`./api/${path}`, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ApiError(0, 'The server does not answer. Check your connection.')
  }
  if (res.status === 204) return undefined as T
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'Server error.')
  return body as T
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// --- Browser database: matches in the trial version, and access to the video files in both.

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('volleysis', 2)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('videos')) db.createObjectStore('videos')
      const matches = db.createObjectStore('matches', { keyPath: 'id' })
      // The first trial versions used another store. It is copied, and kept as a backup.
      if (!db.objectStoreNames.contains('matchs')) return
      const old = req.transaction!.objectStore('matchs').getAll()
      old.onsuccess = () => {
        for (const m of old.result) matches.put(upgradeMatch(m))
      }
    }
    req.onsuccess = () => {
      // Another tab opening a newer version must not be blocked by this one.
      req.result.onversionchange = () => req.result.close()
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('Close the other VolleySis tabs, then reload this page.'))
  })
}
async function idb<T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tr = db.transaction(store, mode)
      const req = f(tr.objectStore(store))
      tr.oncomplete = () => resolve(req.result)
      tr.onerror = tr.onabort = () => reject(tr.error)
    })
  } finally {
    db.close()
  }
}

type Handle = FileSystemFileHandle | undefined
export const videoFiles = {
  remember: (matchId: string, videoId: string, h: FileSystemFileHandle) =>
    idb('videos', 'readwrite', (s) => s.put(h, `${matchId}/${videoId}`)).catch(() => {}),
  /** The very first matches stored their only video under the match id. */
  find: (matchId: string, videoId: string) =>
    idb<Handle>('videos', 'readonly', (s) => s.get(`${matchId}/${videoId}`))
      .then((h) => h ?? (videoId === FIRST_VIDEO ? idb<Handle>('videos', 'readonly', (s) => s.get(matchId)) : undefined))
      .catch(() => undefined),
  forget: (matchId: string) =>
    idb('videos', 'readwrite', (s) => s.delete(IDBKeyRange.bound(matchId, `${matchId}/\uffff`))).catch(() => {}),
}

// --- Matches

const localMatches = {
  list: async () => (await idb<Match[]>('matches', 'readonly', (s) => s.getAll())).map(summarize),
  read: async (id: string) => {
    const m = await idb<Match | undefined>('matches', 'readonly', (s) => s.get(id))
    if (!m) throw new ApiError(404, 'This match does not exist.')
    return m
  },
  save: async (m: Match) => {
    const next = { ...m, version: m.version + 1, updatedAt: new Date().toISOString() }
    await idb('matches', 'readwrite', (s) => s.put(next))
    return { version: next.version, updatedAt: next.updatedAt }
  },
  remove: async (id: string) => void (await idb('matches', 'readwrite', (s) => s.delete(id))),
}
const remoteMatches: typeof localMatches = {
  list: () => api<MatchSummary[]>('matches'),
  read: (id) => api<Match>(`matches/${id}`),
  save: (m) => api(`matches/${m.id}`, json('PUT', m)),
  remove: (id) => api(`matches/${id}`, { method: 'DELETE' }),
}
export const matches = TRIAL ? localMatches : remoteMatches

export type SessionState = { signedIn: false } | { signedIn: true; username: string; admin: boolean }
export const session = {
  state: (): Promise<SessionState> =>
    TRIAL ? Promise.resolve({ signedIn: true, username: '', admin: false }) : api<SessionState>('session'),
  open: (username: string, password: string) => api<void>('session', json('POST', { username, password })),
  close: () => api<void>('session', { method: 'DELETE' }),
}

const pageUrl = (route: string) => `${location.href.split('#')[0]}#/${route}`

export const accounts = {
  list: () => api<AccountSummary[]>('accounts'),
  /** Link to create an account, or to choose a new password when the account exists. */
  invite: async (accountId?: string) =>
    pageUrl(`invitation/${(await api<{ token: string }>('accounts/invitations', json('POST', { accountId }))).token}`),
  remove: (id: string) => api<void>(`accounts/${id}`, { method: 'DELETE' }),
  invitation: (token: string) => api<{ username: string | null }>(`invitations/${token}`),
  accept: (token: string, username: string, password: string) =>
    api<void>(`invitations/${token}`, json('POST', { username, password })),
}

export const shares = {
  list: (matchId: string) => api<Share[]>(`shares?match=${matchId}`),
  create: (p: ShareContent & { matchId: string; forTeam: boolean; clips: string[]; days: number | null }) =>
    /** `missing`: clips the server does not already have. */
    api<Share & { missing: string[] }>('shares', json('POST', p)),
  sendClip: (id: string, actionId: string, clip: Blob, signal?: AbortSignal) =>
    api<void>(`shares/${id}/clips/${actionId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body: clip,
      signal,
    }),
  publish: (id: string) => api<Share>(`shares/${id}/publish`, { method: 'POST' }),
  remove: (id: string) => api<void>(`shares/${id}`, { method: 'DELETE' }),
  open: (id: string) => api<SharedAnalysis>(`public/${id}`),
  clipUrl: (id: string, actionId: string) => `./api/public/${id}/clips/${actionId}.mp4`,
  address: (id: string) => pageUrl(`share/${id}`),
}

export const teamLinks = {
  find: async (team: string) => (await api<{ link: TeamLink | null }>(`team-links?team=${encodeURIComponent(team)}`)).link,
  create: (team: string) => api<TeamLink>('team-links', json('POST', { team })),
  changeCode: (id: string, code: string) => api<TeamLink>(`team-links/${id}`, json('PUT', { code })),
  disable: (id: string) => api<void>(`team-links/${id}`, { method: 'DELETE' }),
  address: (id: string) => pageUrl(`team/${id}`),
  open: (id: string) => api<SharedTeam>(`public/team/${id}`),
  giveCode: (id: string, code: string) => api<void>(`public/team/${id}/code`, json('POST', { code })),
  match: (id: string, matchId: string) => api<SharedAnalysis>(`public/team/${id}/${matchId}`),
  clipUrl: (id: string, matchId: string, actionId: string) => `./api/public/team/${id}/${matchId}/clips/${actionId}.mp4`,
}
