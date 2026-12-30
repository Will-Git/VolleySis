// Browser database: a working copy of every match, and access to the chosen folder and to the video files.
import { FIRST_VIDEO, upgradeMatch } from './legacy.ts'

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
export async function idb<T>(store: 'matches' | 'videos', mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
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

/** The folder shares the store of the video files. Its key cannot be a match id. */
const FOLDER_KEY = '#folder'
export const folderHandle = {
  read: () => idb<FileSystemDirectoryHandle | undefined>('videos', 'readonly', (s) => s.get(FOLDER_KEY)).catch(() => undefined),
  remember: (h: FileSystemDirectoryHandle) => idb('videos', 'readwrite', (s) => s.put(h, FOLDER_KEY)),
}
