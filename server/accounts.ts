import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { AccountSummary } from '../src/lib/model.ts'
import { Refusal, checkId, inTurn, readJson, writeJson } from './files.ts'

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, size: number, o: { N: number }) => Promise<Buffer>
const DAY = 86_400_000
export const SESSION_LENGTH = 30 * DAY
const INVITATION_LENGTH = 7 * DAY

export interface Account {
  id: string
  username: string
  admin: boolean
  createdAt: string
  salt: string
  hash: string
}
interface Invitation {
  token: string
  admin: boolean
  expires: number
  /** Present for a new password on an existing account. */
  accountId?: string
}

const normalize = (x: string) => x.trim().toLowerCase()

/** One folder per account: its matches are only read through it. */
export async function openAccounts(root: string) {
  const accountsDir = path.join(root, 'accounts')
  const invitationsDir = path.join(root, 'invitations')
  await mkdir(accountsDir, { recursive: true })
  await mkdir(invitationsDir, { recursive: true })

  const secretFile = path.join(root, 'secret')
  let secret = await readFile(secretFile, 'utf8').catch(() => '')
  if (!secret) {
    secret = randomBytes(32).toString('hex')
    await writeFile(secretFile, secret, { mode: 0o600 })
  }

  const accountDir = (id: string) => path.join(accountsDir, checkId(id))
  const accountFile = (id: string) => path.join(accountDir(id), 'account.json')
  const invitationFile = (token: string) => path.join(invitationsDir, `${checkId(token)}.json`)
  const read = (id: string) => readJson<Account>(accountFile(id))
  const all = async () => (await Promise.all((await readdir(accountsDir)).map(read))).filter((a) => a !== null)

  const hashOf = async (password: string, salt: string) =>
    (await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32, { N: 16384 })).toString('hex')
  const sign = (a: Account, end: string) =>
    createHmac('sha256', secret).update(`${a.id}\0${end}\0${a.hash}`).digest('base64url')
  const equal = (a: string, b: string) => {
    const [x, y] = [Buffer.from(a), Buffer.from(b)]
    return x.length === y.length && timingSafeEqual(x, y)
  }

  /** Session token. It is worthless once the password changes. */
  const openSession = (a: Account) => {
    const end = String(Date.now() + SESSION_LENGTH)
    return `${a.id}.${end}.${sign(a, end)}`
  }
  const readSession = async (token: string | undefined): Promise<Account | null> => {
    const [id, end, signature] = token?.split('.') ?? []
    if (!signature || !/^[\w-]{4,64}$/.test(id) || !(Number(end) > Date.now())) return null
    const a = await read(id)
    return a && equal(signature, sign(a, end)) ? a : null
  }

  /** Proof that the code of a team link was given. It is worthless once the code changes. */
  const signLink = (id: string, code: string) => createHmac('sha256', secret).update(`link\0${id}\0${code}`).digest('base64url')

  const verify = async (username: string, password: string): Promise<Account | null> => {
    const a = (await all()).find((x) => normalize(x.username) === normalize(username))
    // An unknown account is hashed too: the response time reveals nothing.
    const hash = await hashOf(password, a?.salt ?? '00')
    return a && equal(hash, a.hash) ? a : null
  }

  const invite = async (o: { admin?: boolean; accountId?: string } = {}) => {
    const i: Invitation = { token: randomBytes(24).toString('base64url'), admin: !!o.admin, expires: Date.now() + INVITATION_LENGTH, accountId: o.accountId }
    await writeJson(invitationFile(i.token), i)
    return i.token
  }
  const readInvitation = async (token: string) => {
    const i = await readJson<Invitation>(invitationFile(token))
    if (!i || i.expires < Date.now()) throw new Refusal(404, 'This link is no longer valid. Ask for a new invitation.')
    return i
  }
  /** Creates the account, or changes the password. An invitation works only once. */
  const accept = (token: string, username: unknown, password: unknown) =>
    inTurn('accounts', async () => {
      const i = await readInvitation(token)
      if (typeof password !== 'string' || password.length < 10 || password.length > 200)
        throw new Refusal(400, 'The password must have at least 10 characters.')
      const salt = randomBytes(16).toString('hex')
      const credentials = { salt, hash: await hashOf(password, salt) }
      let a: Account
      if (i.accountId) {
        const current = await read(i.accountId)
        if (!current) throw new Refusal(404, 'This account no longer exists.')
        a = { ...current, ...credentials }
      } else {
        const name = typeof username === 'string' ? username.trim() : ''
        if (name.length < 2 || name.length > 60) throw new Refusal(400, 'Choose a username of 2 to 60 characters.')
        if ((await all()).some((x) => normalize(x.username) === normalize(name))) throw new Refusal(409, 'This username is already taken.')
        a = { id: randomBytes(9).toString('base64url'), username: name, admin: i.admin, createdAt: new Date().toISOString(), ...credentials }
      }
      await mkdir(path.join(accountDir(a.id), 'matches'), { recursive: true })
      await writeJson(accountFile(a.id), a)
      await rm(invitationFile(token), { force: true })
      return a
    })

  return {
    read,
    openSession,
    readSession,
    signLink,
    equal,
    verify,
    invite,
    accept,
    describeInvitation: async (token: string) => {
      const i = await readInvitation(token)
      return { username: i.accountId ? ((await read(i.accountId))?.username ?? null) : null }
    },
    isEmpty: async () => (await all()).length === 0,
    list: async (): Promise<AccountSummary[]> =>
      (await all())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(({ id, username, admin, createdAt }) => ({ id, username, admin, createdAt })),
    remove: (id: string) => rm(accountDir(id), { recursive: true, force: true }),
    matchesDir: (a: Account) => path.join(accountDir(a.id), 'matches'),
    cleanUp: async () => {
      for (const f of await readdir(invitationsDir)) {
        const i = await readJson<Invitation>(path.join(invitationsDir, f))
        if (i && i.expires < Date.now()) await rm(path.join(invitationsDir, f), { force: true })
      }
    },
  }
}
