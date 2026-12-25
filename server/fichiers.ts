import { randomBytes } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'

/** Erreur dont le message est montré à la personne. */
export class Refus extends Error {
  statut: number
  constructor(statut: number, message: string) {
    super(message)
    this.statut = statut
  }
}

export function verifierId(x: unknown): string {
  if (typeof x !== 'string' || !/^[\w-]{4,64}$/.test(x)) throw new Refus(400, 'Identifiant invalide.')
  return x
}

export async function lireJson<T>(f: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(f, 'utf8')) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit. */
export async function ecrireJson(f: string, x: unknown) {
  const tmp = `${f}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(x), { mode: 0o600 })
  await rename(tmp, f)
}

const files = new Map<string, Promise<unknown>>()
/** Exécute les écritures d'un même élément l'une après l'autre. */
export function enSerie<T>(cle: string, f: () => Promise<T>): Promise<T> {
  const p = (files.get(cle) ?? Promise.resolve()).catch(() => {}).then(f)
  files.set(cle, p)
  const fin = () => void (files.get(cle) === p && files.delete(cle))
  p.then(fin, fin)
  return p
}
