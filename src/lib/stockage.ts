import { PREMIERE_VIDEO, migrer, resumer, type AnalysePartagee, type CompteResume, type ContenuPartage, type EquipePartagee, type LienEquipe, type Match, type Partage, type ResumeMatch } from './modele.ts'

declare const __ESSAI__: boolean
/** Version « essai » : un fichier HTML seul, tout reste dans le navigateur, pas de partage. */
export const ESSAI = __ESSAI__

export class ErreurApi extends Error {
  statut: number
  constructor(statut: number, message: string) {
    super(message)
    this.statut = statut
  }
}

async function api<T>(chemin: string, init: RequestInit = {}): Promise<T> {
  let rep: Response
  try {
    rep = await fetch(`./api/${chemin}`, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ErreurApi(0, 'Le serveur ne répond pas. Vérifie ta connexion.')
  }
  if (rep.status === 204) return undefined as T
  const corps = await rep.json().catch(() => null)
  if (!rep.ok) throw new ErreurApi(rep.status, corps?.erreur ?? `Erreur du serveur (${rep.status}).`)
  return corps as T
}
const json = (method: string, corps: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(corps),
})

// --- Base locale du navigateur : matchs en mode essai, et accès aux fichiers vidéo dans tous les cas.

function base(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const d = indexedDB.open('volleysis', 1)
    d.onupgradeneeded = () => {
      d.result.createObjectStore('matchs', { keyPath: 'id' })
      d.result.createObjectStore('videos')
    }
    d.onsuccess = () => ok(d.result)
    d.onerror = () => ko(d.error)
  })
}
async function idb<T>(magasin: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const b = await base()
  try {
    return await new Promise<T>((ok, ko) => {
      const tr = b.transaction(magasin, mode)
      const req = f(tr.objectStore(magasin))
      tr.oncomplete = () => ok(req.result)
      tr.onerror = tr.onabort = () => ko(tr.error)
    })
  } finally {
    b.close()
  }
}

export const videos = {
  memoriser: (matchId: string, videoId: string, h: FileSystemFileHandle) =>
    idb('videos', 'readwrite', (s) => s.put(h, `${matchId}/${videoId}`)).catch(() => {}),
  /** Les anciens matchs rangent leur unique vidéo sous l'identifiant du match. */
  retrouver: (matchId: string, videoId: string) =>
    idb<FileSystemFileHandle | undefined>('videos', 'readonly', (s) => s.get(`${matchId}/${videoId}`))
      .then((h) => h ?? (videoId === PREMIERE_VIDEO ? idb<FileSystemFileHandle | undefined>('videos', 'readonly', (s) => s.get(matchId)) : undefined))
      .catch(() => undefined),
  oublier: (matchId: string) =>
    idb('videos', 'readwrite', (s) => s.delete(IDBKeyRange.bound(matchId, `${matchId}/\uffff`))).catch(() => {}),
}

// --- Matchs

const locaux = {
  lister: async () => (await idb<Match[]>('matchs', 'readonly', (s) => s.getAll())).map(resumer),
  lire: async (id: string) => {
    const m = await idb<Match | undefined>('matchs', 'readonly', (s) => s.get(id))
    if (!m) throw new ErreurApi(404, 'Ce match n’existe pas.')
    return migrer(m)
  },
  enregistrer: async (m: Match) => {
    const suivant = { ...m, version: m.version + 1, modifieLe: new Date().toISOString() }
    await idb('matchs', 'readwrite', (s) => s.put(suivant))
    return { version: suivant.version, modifieLe: suivant.modifieLe }
  },
  supprimer: async (id: string) => void (await idb('matchs', 'readwrite', (s) => s.delete(id))),
}
const distants: typeof locaux = {
  lister: () => api<ResumeMatch[]>('matchs'),
  lire: async (id) => migrer(await api<Match>(`matchs/${id}`)),
  enregistrer: (m) => api(`matchs/${m.id}`, json('PUT', m)),
  supprimer: (id) => api(`matchs/${id}`, { method: 'DELETE' }),
}
export const matchs = ESSAI ? locaux : distants

export type EtatSession = { connecte: false } | { connecte: true; identifiant: string; admin: boolean }
export const session = {
  etat: (): Promise<EtatSession> =>
    ESSAI ? Promise.resolve({ connecte: true, identifiant: '', admin: false }) : api<EtatSession>('session'),
  ouvrir: (identifiant: string, motDePasse: string) => api<void>('session', json('POST', { identifiant, motDePasse })),
  fermer: () => api<void>('session', { method: 'DELETE' }),
}

const pageDe = (route: string) => `${location.href.split('#')[0]}#/${route}`

export const comptes = {
  lister: () => api<CompteResume[]>('comptes'),
  /** Lien pour créer un compte, ou pour choisir un nouveau mot de passe si le compte existe. */
  inviter: async (compteId?: string) =>
    pageDe(`invitation/${(await api<{ jeton: string }>('comptes/invitations', json('POST', { compteId }))).jeton}`),
  supprimer: (id: string) => api<void>(`comptes/${id}`, { method: 'DELETE' }),
  invitation: (jeton: string) => api<{ identifiant: string | null }>(`invitations/${jeton}`),
  accepter: (jeton: string, identifiant: string, motDePasse: string) =>
    api<void>(`invitations/${jeton}`, json('POST', { identifiant, motDePasse })),
}

export const partages = {
  lister: (matchId: string) => api<Partage[]>(`partages?match=${matchId}`),
  creer: (p: ContenuPartage & { matchId: string; pourEquipe: boolean; extraits: string[]; jours: number | null }) =>
    /** `manquants` : extraits que le serveur n'a pas déjà. */
    api<Partage & { manquants: string[] }>('partages', json('POST', p)),
  envoyerExtrait: (id: string, actionId: string, clip: Blob, signal?: AbortSignal) =>
    api<void>(`partages/${id}/extraits/${actionId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body: clip,
      signal,
    }),
  publier: (id: string) => api<Partage>(`partages/${id}/publier`, { method: 'POST' }),
  supprimer: (id: string) => api<void>(`partages/${id}`, { method: 'DELETE' }),
  ouvrir: (id: string) => api<AnalysePartagee>(`public/${id}`),
  urlExtrait: (id: string, actionId: string) => `./api/public/${id}/extraits/${actionId}.mp4`,
  lien: (id: string) => pageDe(`p/${id}`),
}

export const liens = {
  lire: async (equipe: string) => (await api<{ lien: LienEquipe | null }>(`liens?equipe=${encodeURIComponent(equipe)}`)).lien,
  creer: (equipe: string) => api<LienEquipe>('liens', json('POST', { equipe })),
  changerCode: (id: string, code: string) => api<LienEquipe>(`liens/${id}`, json('PUT', { code })),
  desactiver: (id: string) => api<void>(`liens/${id}`, { method: 'DELETE' }),
  adresse: (id: string) => pageDe(`e/${id}`),
  ouvrir: (id: string) => api<EquipePartagee>(`public/equipe/${id}`),
  donnerCode: (id: string, code: string) => api<void>(`public/equipe/${id}/code`, json('POST', { code })),
  match: (id: string, matchId: string) => api<AnalysePartagee>(`public/equipe/${id}/${matchId}`),
  urlExtrait: (id: string, matchId: string, actionId: string) => `./api/public/equipe/${id}/${matchId}/extraits/${actionId}.mp4`,
}
