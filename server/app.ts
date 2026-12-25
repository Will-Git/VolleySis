import express, { type NextFunction, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { link, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { prepareShare, sameTeam, summarize, validateMatch, type Match, type Share, type SharedAnalysis, type SharedTeam, type TeamLink } from '../src/lib/model.ts'
import { SESSION_LENGTH, openAccounts, type Account } from './accounts.ts'
import { Refusal, checkId, inTurn, readJson, writeJson } from './files.ts'

const DAY = 86_400_000
const MAX_CLIP_SIZE = 100 * 1024 * 1024
const MAX_CLIPS = 200

// Messages shown to the person. The page translates them.
const NO_SHARE = 'This share does not exist or was deleted.'
const NO_CLIP = 'This clip is no longer available.'
const CLIP_TOO_BIG = 'This clip is too large.'

/** A share as stored on disk. */
interface ShareRecord extends Omit<Share, 'clipCount' | 'bytes'> {
  accountId: string
  /** Seconds kept around each action: a clip is only reused when they did not change. */
  margins: string
  analysis: SharedAnalysis
}
type LinkRecord = TeamLink & { accountId: string }

export async function createApp({ folder }: { folder: string }) {
  const root = path.resolve(folder)
  const sharesDir = path.join(root, 'shares')
  const linksDir = path.join(root, 'team-links')
  await mkdir(sharesDir, { recursive: true })
  await mkdir(linksDir, { recursive: true })
  const accounts = await openAccounts(root)

  const matchFile = (a: Account, i: string) => path.join(accounts.matchesDir(a), `${i}.json`)
  const shareDir = (i: string) => path.join(sharesDir, i)
  const shareFile = (i: string) => path.join(shareDir(i), 'share.json')
  const clipFile = (i: string, a: string) => path.join(shareDir(i), `${a}.mp4`)

  const setCookie = (req: Request, res: Response, value: string, maxAge: number) =>
    res.cookie('volleysis', value, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge, path: '/' })
  const cookie = (req: Request, name: string) =>
    (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1)
  const accountOf = (req: Request) => accounts.readSession(cookie(req, 'volleysis'))
  /** Signed-in account, checked by the guard placed before the private routes. */
  const me = (res: Response) => res.locals.account as Account

  const failures = new Map<string, { n: number; end: number }>()
  /** Limits password or code attempts, by address and target. Returns a way to clear the counter. */
  const countAttempt = (req: Request, target = '') => {
    const key = `${req.ip} ${target}`
    const now = Date.now()
    for (const [k, v] of failures) if (v.end < now) failures.delete(k)
    const e = failures.get(key) ?? { n: 0, end: now + 15 * 60_000 }
    if (e.n >= 10) throw new Refusal(429, 'Too many attempts. Try again in a few minutes.')
    failures.set(key, { ...e, n: e.n + 1 })
    return () => void failures.delete(key)
  }

  // --- Shares

  const describe = async (s: ShareRecord): Promise<Share> => {
    const { analysis: _, accountId: __, margins: ___, ...rest } = s
    const clips = (await readdir(shareDir(s.id))).filter((f) => f.endsWith('.mp4'))
    const sizes = await Promise.all(clips.map((f) => stat(path.join(shareDir(s.id), f)).then((x) => x.size)))
    return { ...rest, clipCount: clips.length, bytes: sizes.reduce((a, b) => a + b, 0) }
  }
  const readShare = async (i: string) => {
    const s = await readJson<ShareRecord>(shareFile(i))
    if (!s) throw new Refusal(404, NO_SHARE)
    return s
  }
  /** The share, only if it belongs to the signed-in account. */
  const myShare = async (req: Request, res: Response) => {
    const s = await readShare(checkId(req.params.id))
    if (s.accountId !== me(res).id) throw new Refusal(404, NO_SHARE)
    return s
  }
  const allShares = async () => {
    const l = await Promise.all((await readdir(sharesDir)).map((i) => readJson<ShareRecord>(shareFile(i))))
    return l.filter((s) => s !== null)
  }
  const removeShares = async (concerned: (s: ShareRecord) => boolean) => {
    for (const s of await allShares()) if (concerned(s)) await rm(shareDir(s.id), { recursive: true, force: true })
  }
  const isExpired = (s: ShareRecord) => !!s.clipsExpireAt && Date.parse(s.clipsExpireAt) <= Date.now()

  // --- Team links

  const linkFile = (i: string) => path.join(linksDir, `${i}.json`)
  const allLinks = async () => {
    const l = await Promise.all((await readdir(linksDir)).filter((f) => f.endsWith('.json')).map((f) => readJson<LinkRecord>(path.join(linksDir, f))))
    return l.filter((x) => x !== null)
  }
  const findLink = async (accountId: string, team: string) =>
    (await allLinks()).find((l) => l.accountId === accountId && sameTeam(l.team, team)) ?? null
  const publicLink = ({ accountId: _, ...l }: LinkRecord): TeamLink => l
  const createLink = (accountId: string, team: string) =>
    inTurn(`team-links/${accountId}`, async () => {
      const existing = await findLink(accountId, team)
      if (existing) return existing
      const l: LinkRecord = { id: randomBytes(16).toString('base64url'), accountId, team, createdAt: new Date().toISOString(), code: '' }
      await writeJson(linkFile(l.id), l)
      return l
    })
  const myLink = async (req: Request, res: Response) => {
    const l = await readJson<LinkRecord>(linkFile(checkId(req.params.id)))
    if (l?.accountId !== me(res).id) throw new Refusal(404, 'This link no longer exists.')
    return l
  }
  const readLink = async (req: Request) => {
    const l = await readJson<LinkRecord>(linkFile(checkId(req.params.id)))
    if (!l) throw new Refusal(404, 'This link does not exist or was disabled.')
    return l
  }
  /** The link, if it asks for no code or if the right code was given. */
  const openLink = async (req: Request) => {
    const l = await readLink(req)
    if (l.code && !accounts.equal(cookie(req, `team-${l.id}`) ?? '', accounts.signLink(l.id, l.code)))
      throw new Refusal(401, 'This link asks for a code. Your coach can give it to you.')
    return l
  }
  const publishedFor = async (l: LinkRecord) =>
    (await allShares()).filter((s) => s.forTeam && s.ready && s.accountId === l.accountId && sameTeam(s.analysis.team, l.team))
  const publishedMatch = async (req: Request) => {
    const [l, m] = [await openLink(req), checkId(req.params.match)]
    const s = (await publishedFor(l)).find((x) => x.matchId === m)
    if (!s) throw new Refusal(404, 'This match is no longer shared.')
    return s
  }

  /** Deletes expired clips, and shares abandoned while being sent. */
  async function cleanUp() {
    await accounts.cleanUp()
    for (const s of await allShares()) {
      if (!s.ready && Date.parse(s.createdAt) < Date.now() - DAY) {
        await rm(shareDir(s.id), { recursive: true, force: true })
      } else if (isExpired(s)) {
        for (const f of await readdir(shareDir(s.id)))
          if (f.endsWith('.mp4')) await rm(path.join(shareDir(s.id), f), { force: true })
      }
    }
  }

  // --- Application

  const app = express()
  app.disable('x-powered-by')
  // The reverse proxy (Caddy, Nginx) runs on the same machine or the same Docker network.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; media-src 'self' blob:; img-src 'self' data: blob:; font-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    })
    next()
  })

  const api = express.Router()
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  const small = express.json({ limit: '2kb' })
  api.get('/session', async (req, res) => {
    const a = await accountOf(req)
    res.json(a ? { signedIn: true, username: a.username, admin: a.admin } : { signedIn: false })
  })
  api.post('/session', small, async (req, res) => {
    const { username, password } = req.body ?? {}
    const clear = countAttempt(req)
    const a = typeof username === 'string' && typeof password === 'string' && password.length <= 200 ? await accounts.verify(username, password) : null
    if (!a) throw new Refusal(401, 'Wrong username or password.')
    clear()
    setCookie(req, res, accounts.openSession(a), SESSION_LENGTH)
    res.status(204).end()
  })
  api.delete('/session', (req, res) => {
    setCookie(req, res, '', 0)
    res.status(204).end()
  })
  api.get('/invitations/:token', async (req, res) => void res.json(await accounts.describeInvitation(checkId(req.params.token))))
  api.post('/invitations/:token', small, async (req, res) => {
    const a = await accounts.accept(checkId(req.params.token), req.body?.username, req.body?.password)
    setCookie(req, res, accounts.openSession(a), SESSION_LENGTH)
    res.status(204).end()
  })

  // Public: only with a share link
  const analysisOf = (s: ShareRecord): SharedAnalysis => ({ ...s.analysis, clips: isExpired(s) ? [] : s.analysis.clips })
  const sendClip = (s: ShareRecord, name: unknown, res: Response, next: NextFunction) => {
    const a = checkId(String(name).replace(/\.mp4$/, ''))
    if (isExpired(s) || !s.analysis.clips.includes(a)) throw new Refusal(404, NO_CLIP)
    res.set('Cache-Control', 'private, max-age=3600')
    res.sendFile(clipFile(s.id, a), { cacheControl: false }, (e) => e && !res.headersSent && next(new Refusal(404, NO_CLIP)))
  }
  const publicShare = async (req: Request) => {
    const s = await readShare(checkId(req.params.id))
    if (!s.ready || s.forTeam) throw new Refusal(404, NO_SHARE)
    return s
  }
  api.get('/public/team/:id', async (req, res) => {
    const l = await openLink(req)
    const view: SharedTeam = {
      team: l.team,
      matches: (await publishedFor(l))
        .map((s) => ({ id: s.matchId, date: s.analysis.date, opponent: s.analysis.opponent, sets: s.analysis.sets }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    }
    res.json(view)
  })
  api.post('/public/team/:id/code', small, async (req, res) => {
    const l = await readLink(req)
    const clear = countAttempt(req, l.id)
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (!accounts.equal(accounts.signLink(l.id, code), accounts.signLink(l.id, l.code))) throw new Refusal(403, 'This is not the right code.')
    clear()
    res.cookie(`team-${l.id}`, accounts.signLink(l.id, l.code), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 180 * DAY, path: '/' })
    res.status(204).end()
  })
  api.get('/public/team/:id/:match', async (req, res) => void res.json(analysisOf(await publishedMatch(req))))
  api.get('/public/team/:id/:match/clips/:name', async (req, res, next) => sendClip(await publishedMatch(req), req.params.name, res, next))
  api.get('/public/:id', async (req, res) => void res.json(analysisOf(await publicShare(req))))
  api.get('/public/:id/clips/:name', async (req, res, next) => sendClip(await publicShare(req), req.params.name, res, next))

  // Everything else needs an account
  api.use(async (req, res, next) => {
    res.locals.account = await accountOf(req)
    next(res.locals.account ? undefined : new Refusal(401, 'Sign in to continue.'))
  })

  const adminOnly = (_req: Request, res: Response, next: NextFunction) =>
    next(me(res).admin ? undefined : new Refusal(403, 'Only for the administrator.'))
  api.get('/accounts', adminOnly, async (_req, res) => void res.json(await accounts.list()))
  api.post('/accounts/invitations', adminOnly, small, async (req, res) => {
    const accountId = req.body?.accountId === undefined ? undefined : checkId(req.body.accountId)
    if (accountId && !(await accounts.read(accountId))) throw new Refusal(404, 'This account no longer exists.')
    res.status(201).json({ token: await accounts.invite({ accountId }) })
  })
  api.delete('/accounts/:id', adminOnly, async (req, res) => {
    const i = checkId(req.params.id)
    if (i === me(res).id) throw new Refusal(400, 'You cannot delete your own account.')
    await removeShares((s) => s.accountId === i)
    for (const l of await allLinks()) if (l.accountId === i) await rm(linkFile(l.id), { force: true })
    await accounts.remove(i)
    res.status(204).end()
  })

  api.get('/matches', async (_req, res) => {
    const dir = accounts.matchesDir(me(res))
    const names = (await readdir(dir)).filter((f) => f.endsWith('.json'))
    const l = await Promise.all(names.map((f) => readJson<Match>(path.join(dir, f))))
    res.json(l.filter((m) => m !== null).map(summarize))
  })
  api.get('/matches/:id', async (req, res) => {
    const m = await readJson<Match>(matchFile(me(res), checkId(req.params.id)))
    if (!m) throw new Refusal(404, 'This match does not exist.')
    res.json(m)
  })
  api.put('/matches/:id', express.json({ limit: '10mb' }), async (req, res) => {
    const i = checkId(req.params.id)
    let m: Match
    try {
      m = validateMatch(req.body)
    } catch (e) {
      throw new Refusal(400, (e as Error).message)
    }
    if (m.id !== i) throw new Refusal(400, 'Invalid address.')
    const saved = await inTurn(`${me(res).id}/${i}`, async () => {
      const current = await readJson<Match>(matchFile(me(res), i))
      if ((current?.version ?? 0) !== m.version)
        throw new Refusal(409, 'This match was changed elsewhere. Reload the page to get the latest version.')
      const next = { ...m, version: m.version + 1, updatedAt: new Date().toISOString() }
      await writeJson(matchFile(me(res), i), next)
      return { version: next.version, updatedAt: next.updatedAt }
    })
    res.json(saved)
  })
  api.delete('/matches/:id', async (req, res) => {
    const i = checkId(req.params.id)
    await inTurn(`${me(res).id}/${i}`, async () => {
      await removeShares((s) => s.accountId === me(res).id && s.matchId === i)
      await rm(matchFile(me(res), i), { force: true })
    })
    res.status(204).end()
  })

  api.get('/shares', async (req, res) => {
    const m = checkId(req.query.match)
    const l = (await allShares()).filter((s) => s.accountId === me(res).id && s.matchId === m && s.ready)
    l.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    res.json(await Promise.all(l.map(describe)))
  })
  api.post('/shares', express.json({ limit: '100kb' }), async (req, res) => {
    const { clips, days } = req.body ?? {}
    const forTeam = req.body?.forTeam === true
    // The team link never contains the opponent analysis.
    const content = {
      withNames: req.body?.withNames === true,
      withTeam: forTeam || req.body?.withTeam === true,
      withOpponent: !forTeam && req.body?.withOpponent === true,
    }
    if (!content.withTeam && !content.withOpponent) throw new Refusal(400, 'Choose at least one team to share.')
    const m = await readJson<Match>(matchFile(me(res), checkId(req.body?.matchId)))
    if (!m) throw new Refusal(404, 'This match does not exist.')
    if (!Array.isArray(clips) || clips.length > MAX_CLIPS) throw new Refusal(400, 'A share can hold up to 200 clips.')
    const analysis = prepareShare(m, content)
    const known = new Set(analysis.actions.map((a) => a.id))
    if (!clips.every((a) => typeof a === 'string' && known.has(a))) throw new Refusal(400, 'Invalid request.')
    if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) throw new Refusal(400, 'Invalid request.')
    const s: ShareRecord = {
      id: randomBytes(16).toString('base64url'),
      accountId: me(res).id,
      matchId: m.id,
      createdAt: new Date().toISOString(),
      withClips: clips.length > 0,
      ...content,
      clipsExpireAt: clips.length && days ? new Date(Date.now() + days * DAY).toISOString() : null,
      ready: false,
      forTeam,
      matchVersion: m.version,
      margins: `${m.settings.before}/${m.settings.after}`,
      analysis: { ...analysis, clips },
    }
    await mkdir(shareDir(s.id))
    await writeJson(shareFile(s.id), s)
    // An update reuses the clips already sent whose time did not change.
    const previous = forTeam
      ? (await allShares()).find((x) => x.forTeam && x.ready && !isExpired(x) && x.accountId === s.accountId && x.matchId === s.matchId && x.margins === s.margins)
      : undefined
    const times = new Map(previous?.analysis.actions.map((a) => [a.id, `${a.video ?? 0}/${a.t}`]))
    const missing: string[] = []
    for (const a of analysis.actions) {
      if (!clips.includes(a.id)) continue
      const reused = times.get(a.id) === `${a.video ?? 0}/${a.t}` && (await link(clipFile(previous!.id, a.id), clipFile(s.id, a.id)).then(() => true, () => false))
      if (!reused) missing.push(a.id)
    }
    res.status(201).json({ ...(await describe(s)), missing })
  })
  api.put('/shares/:id/clips/:action', async (req, res) => {
    const s = await myShare(req, res)
    const a = checkId(req.params.action)
    if (s.ready || !s.analysis.clips.includes(a)) throw new Refusal(400, 'Invalid request.')
    if (Number(req.headers['content-length'] ?? 0) > MAX_CLIP_SIZE) throw new Refusal(413, CLIP_TOO_BIG)
    const tmp = `${clipFile(s.id, a)}.tmp`
    let received = 0
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        received += chunk.length
        done(received > MAX_CLIP_SIZE ? new Refusal(413, CLIP_TOO_BIG) : null, chunk)
      },
    })
    try {
      await pipeline(req, limit, createWriteStream(tmp, { mode: 0o600 }))
      await rename(tmp, clipFile(s.id, a))
    } catch (e) {
      await rm(tmp, { force: true })
      throw e
    }
    res.status(204).end()
  })
  api.post('/shares/:id/publish', async (req, res) => {
    const s = await myShare(req, res)
    const received = new Set(await readdir(shareDir(s.id)))
    if (!s.analysis.clips.every((a) => received.has(`${a}.mp4`))) throw new Refusal(409, 'Some clips are missing.')
    s.ready = true
    await writeJson(shareFile(s.id), s)
    if (s.forTeam) {
      await createLink(s.accountId, s.analysis.team)
      await removeShares((x) => x.forTeam && x.id !== s.id && x.accountId === s.accountId && x.matchId === s.matchId)
    }
    res.json(await describe(s))
  })
  api.delete('/shares/:id', async (req, res) => {
    await rm(shareDir((await myShare(req, res)).id), { recursive: true, force: true })
    res.status(204).end()
  })

  api.get('/team-links', async (req, res) => {
    const l = await findLink(me(res).id, String(req.query.team ?? ''))
    res.json({ link: l && publicLink(l) })
  })
  api.post('/team-links', small, async (req, res) => {
    const team = typeof req.body?.team === 'string' ? req.body.team.trim() : ''
    if (!team || team.length > 200) throw new Refusal(400, 'Invalid request.')
    res.status(201).json(publicLink(await createLink(me(res).id, team)))
  })
  api.put('/team-links/:id', small, async (req, res) => {
    const l = await myLink(req, res)
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (code && (code.length < 4 || code.length > 40)) throw new Refusal(400, 'The code must have 4 to 40 characters.')
    await writeJson(linkFile(l.id), { ...l, code })
    res.json(publicLink({ ...l, code }))
  })
  api.delete('/team-links/:id', async (req, res) => {
    await rm(linkFile((await myLink(req, res)).id), { force: true })
    res.status(204).end()
  })
  api.use((_req, _res, next) => next(new Refusal(404, 'Invalid address.')))

  app.use('/api', api)
  const site = path.resolve(import.meta.dirname, '../dist')
  app.use('/assets', express.static(path.join(site, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
  app.use(express.static(site, { cacheControl: false, setHeaders: (res) => void res.set('Cache-Control', 'no-cache') }))

  app.use((e: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e)
    const status = e.status ?? 500
    if (status >= 500) console.error(e)
    res.status(status).json({ error: e instanceof Refusal ? e.message : status >= 500 ? 'Server error.' : 'Invalid request.' })
  })
  return { app, accounts, cleanUp }
}
