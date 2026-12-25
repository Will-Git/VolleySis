import { mkdtemp, rm } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { createApp } from '../../server/app.ts'
import { sampleMatch } from '../../src/lib/sample.ts'

let folder: string
let server: Server
let base: string
let app: Awaited<ReturnType<typeof createApp>>

type Call = (method: string, route: string, body?: unknown) => Promise<{ status: number; body: any; raw: Response }>
/** A browser with its own cookie. */
function client(): Call {
  let cookie = ''
  return async (method, route, body) => {
    const clip = body instanceof Uint8Array
    const raw = await fetch(`${base}/api/${route}`, {
      method,
      headers: { cookie, ...(body ? { 'Content-Type': clip ? 'video/mp4' : 'application/json' } : {}) },
      body: clip ? (body as Uint8Array<ArrayBuffer>) : body ? JSON.stringify(body) : undefined,
    })
    cookie = raw.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const text = await raw.clone().text()
    return { status: raw.status, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text, raw }
  }
}
const admin = client()
const other = client()
const anonymous = client()

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), 'volleysis-'))
  app = await createApp({ folder })
  server = app.app.listen(0)
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const token = await app.accounts.invite({ admin: true })
  expect((await admin('POST', `invitations/${token}`, { username: 'Admin', password: 'a good password' })).status).toBe(204)
  expect((await anonymous('POST', `invitations/${token}`, { username: 'Bis', password: 'a good password' })).status).toBe(404)
  const { body } = await admin('POST', 'accounts/invitations', {})
  expect((await other('POST', `invitations/${body.token}`, { username: 'Other', password: 'another secret' })).status).toBe(204)
})
afterAll(async () => {
  server.close()
  await rm(folder, { recursive: true, force: true })
})

it('refuses visitors without an account, and keeps the accounts for the administrator', async () => {
  expect((await anonymous('GET', 'matches')).status).toBe(401)
  expect((await other('GET', 'accounts')).status).toBe(403)
  expect((await other('POST', 'accounts/invitations', {})).status).toBe(403)
  expect((await admin('GET', 'accounts')).body).toHaveLength(2)
  expect(JSON.stringify((await admin('GET', 'accounts')).body)).not.toContain('hash')
})

it('separates the matches of each coach, and their shares', async () => {
  const m = sampleMatch('match-1')
  expect((await admin('PUT', 'matches/match-1', m)).body.version).toBe(1)
  expect((await admin('PUT', 'matches/match-1', m)).status).toBe(409)
  expect((await other('GET', 'matches')).body).toEqual([])
  expect((await other('GET', 'matches/match-1')).status).toBe(404)
  // The same id for another coach is another match.
  expect((await other('PUT', 'matches/match-1', m)).status).toBe(200)

  const a = m.actions.find((x) => x.side === 'us')!.id
  const content = { matchId: 'match-1', withNames: false, withTeam: true, withOpponent: false, clips: [a], days: 7 }
  const { body: p } = await admin('POST', 'shares', content)
  expect((await anonymous('GET', `public/${p.id}`)).status).toBe(404)
  expect((await admin('POST', `shares/${p.id}/publish`)).status).toBe(409)
  expect((await other('PUT', `shares/${p.id}/clips/${a}`, new Uint8Array([1]))).status).toBe(404)
  expect((await admin('PUT', `shares/${p.id}/clips/${a}`, new Uint8Array([1, 2, 3, 4]))).status).toBe(204)
  expect((await admin('POST', `shares/${p.id}/publish`)).body).toMatchObject({ clipCount: 1, bytes: 4 })

  const seen = await anonymous('GET', `public/${p.id}`)
  expect(seen.body.clips).toEqual([a])
  expect(JSON.stringify(seen.body)).not.toMatch(/Sacha|"side":"them"/)
  const clip = await fetch(`${base}/api/public/${p.id}/clips/${a}.mp4`, { headers: { Range: 'bytes=1-2' } })
  expect([clip.status, clip.headers.get('content-type'), (await clip.arrayBuffer()).byteLength]).toEqual([206, 'video/mp4', 2])

  expect((await other('DELETE', `shares/${p.id}`)).status).toBe(404)
  expect((await other('GET', 'shares?match=match-1')).body).toEqual([])
  // An opponent clip cannot go in a share without the opponent.
  const theirs = m.actions.find((x) => x.side === 'them')!.id
  expect((await admin('POST', 'shares', { ...content, clips: [theirs] })).status).toBe(400)

  expect((await admin('DELETE', 'matches/match-1')).status).toBe(204)
  expect((await anonymous('GET', `public/${p.id}`)).status).toBe(404)
  expect((await other('GET', 'matches/match-1')).status).toBe(200)
})

it('publishes the matches of a team behind a single link', async () => {
  const m = sampleMatch('match-2')
  await admin('PUT', 'matches/match-2', m)
  const [a, b] = m.actions.filter((x) => x.side === 'us' && x.playerId).map((x) => x.id)
  const publish = async (clips: string[]) => {
    const { body: p } = await admin('POST', 'shares', { matchId: 'match-2', forTeam: true, withNames: true, withOpponent: true, clips, days: 7 })
    for (const x of p.missing) await admin('PUT', `shares/${p.id}/clips/${x}`, new Uint8Array([1, 2, 3]))
    expect((await admin('POST', `shares/${p.id}/publish`)).status).toBe(200)
    return p
  }
  const p1 = await publish([a])
  expect(p1.missing).toEqual([a])
  const search = `team-links?team=${encodeURIComponent(m.team)}`
  const { link } = (await admin('GET', search)).body
  expect((await other('GET', search)).body.link).toBeNull()
  expect(link).not.toHaveProperty('accountId')

  expect((await anonymous('GET', `public/team/${link.id}`)).body.matches).toMatchObject([{ id: 'match-2' }])
  const seen = (await anonymous('GET', `public/team/${link.id}/match-2`)).body
  expect(seen.clips).toEqual([a])
  // The opponent stays private even when asked for, and the published match has no other address.
  expect(JSON.stringify(seen)).not.toContain('"side":"them"')
  expect((await anonymous('GET', `public/${p1.id}`)).status).toBe(404)
  expect((await anonymous('GET', `public/${p1.id}/clips/${a}.mp4`)).status).toBe(404)

  // An update replaces the published match and reuses the clip already sent.
  const p2 = await publish([a, b])
  expect(p2.missing).toEqual([b])
  expect((await admin('GET', 'shares?match=match-2')).body).toHaveLength(1)
  for (const x of [a, b]) expect((await anonymous('GET', `public/team/${link.id}/match-2/clips/${x}.mp4`)).status).toBe(200)

  // The code also protects the matches and the clips, and is worth nothing once changed.
  expect((await other('PUT', `team-links/${link.id}`, { code: 'pirate' })).status).toBe(404)
  expect((await admin('PUT', `team-links/${link.id}`, { code: 'smash' })).body.code).toBe('smash')
  const player = client()
  for (const x of ['', '/match-2', `/match-2/clips/${a}.mp4`]) expect((await player('GET', `public/team/${link.id}${x}`)).status).toBe(401)
  const refusal = await player('POST', `public/team/${link.id}/code`, { code: 'wrong' })
  expect([refusal.status, JSON.stringify(refusal.body).includes('smash')]).toEqual([403, false])
  expect((await player('POST', `public/team/${link.id}/code`, { code: 'smash' })).status).toBe(204)
  expect((await player('GET', `public/team/${link.id}/match-2`)).status).toBe(200)
  await admin('PUT', `team-links/${link.id}`, { code: 'another code' })
  expect((await player('GET', `public/team/${link.id}`)).status).toBe(401)

  expect((await other('DELETE', `team-links/${link.id}`)).status).toBe(404)
  expect((await admin('DELETE', `team-links/${link.id}`)).status).toBe(204)
  expect((await anonymous('GET', `public/team/${link.id}`)).status).toBe(404)
  // A new link has a new address and finds the published matches.
  const { body: renewed } = await admin('POST', 'team-links', { team: m.team })
  expect(renewed.id).not.toBe(link.id)
  expect((await anonymous('GET', `public/team/${renewed.id}`)).body.matches).toHaveLength(1)
  await admin('DELETE', 'matches/match-2')
  expect((await anonymous('GET', `public/team/${renewed.id}`)).body.matches).toEqual([])
})

it('refuses invalid paths and matches', async () => {
  expect((await admin('GET', 'matches/..%2f..%2fsecret')).status).toBe(400)
  expect((await admin('PUT', 'matches/abcd', { id: 'abcd' })).status).toBe(400)
})

it('changes the password, closes the old sessions, then limits the attempts', async () => {
  const { body: list } = await admin('GET', 'accounts')
  const { body } = await admin('POST', 'accounts/invitations', { accountId: list[1].id })
  expect((await anonymous('GET', `invitations/${body.token}`)).body).toEqual({ username: 'Other' })
  const renamed = client()
  await renamed('POST', `invitations/${body.token}`, { password: 'brand new secret' })
  expect((await other('GET', 'matches')).status).toBe(401)
  expect((await renamed('GET', 'matches')).body).toHaveLength(1)
  expect((await other('POST', 'session', { username: 'other', password: 'brand new secret' })).status).toBe(204)
  let status = 0
  for (let i = 0; i < 11; i++) status = (await anonymous('POST', 'session', { username: 'Admin', password: 'wrong' })).status
  expect(status).toBe(429)
})
