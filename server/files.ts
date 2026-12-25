import { randomBytes } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'

/** Error whose message is shown to the person. The page translates it. */
export class Refusal extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function checkId(x: unknown): string {
  if (typeof x !== 'string' || !/^[\w-]{4,64}$/.test(x)) throw new Refusal(400, 'Invalid address.')
  return x
}

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Writes next to the file, then renames: a power cut never leaves a half-written file. */
export async function writeJson(file: string, x: unknown) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, JSON.stringify(x), { mode: 0o600 })
  await rename(tmp, file)
}

const queues = new Map<string, Promise<unknown>>()
/** Runs the writes of one item one after the other. */
export function inTurn<T>(key: string, f: () => Promise<T>): Promise<T> {
  const p = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(f)
  queues.set(key, p)
  const done = () => void (queues.get(key) === p && queues.delete(key))
  p.then(done, done)
  return p
}
