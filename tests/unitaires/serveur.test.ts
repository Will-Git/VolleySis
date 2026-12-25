import { mkdtemp, rm } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { creerApplication } from '../../server/application.ts'
import { matchExemple } from '../../src/lib/exemple.ts'

let dossier: string
let serveur: Server
let base: string
let app: Awaited<ReturnType<typeof creerApplication>>

type Appel = (methode: string, chemin: string, corps?: unknown) => Promise<{ statut: number; corps: any; brut: Response }>
/** Un navigateur avec son propre cookie. */
function client(): Appel {
  let cookie = ''
  return async (method, chemin, corps) => {
    const clip = corps instanceof Uint8Array
    const brut = await fetch(`${base}/api/${chemin}`, {
      method,
      headers: { cookie, ...(corps ? { 'Content-Type': clip ? 'video/mp4' : 'application/json' } : {}) },
      body: clip ? (corps as Uint8Array<ArrayBuffer>) : corps ? JSON.stringify(corps) : undefined,
    })
    cookie = brut.headers.get('set-cookie')?.split(';')[0] ?? cookie
    const texte = await brut.clone().text()
    return { statut: brut.status, corps: texte.startsWith('{') || texte.startsWith('[') ? JSON.parse(texte) : texte, brut }
  }
}
const admin = client()
const autre = client()
const anonyme = client()

beforeAll(async () => {
  dossier = await mkdtemp(path.join(tmpdir(), 'volleysis-'))
  app = await creerApplication({ dossier })
  serveur = app.app.listen(0)
  base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`
  const jeton = await app.comptes.inviter({ admin: true })
  expect((await admin('POST', `invitations/${jeton}`, { identifiant: 'Admin', motDePasse: 'un mot de passe' })).statut).toBe(204)
  expect((await anonyme('POST', `invitations/${jeton}`, { identifiant: 'Bis', motDePasse: 'un mot de passe' })).statut).toBe(404)
  const { corps } = await admin('POST', 'comptes/invitations', {})
  expect((await autre('POST', `invitations/${corps.jeton}`, { identifiant: 'Autre', motDePasse: 'encore un secret' })).statut).toBe(204)
})
afterAll(async () => {
  serveur.close()
  await rm(dossier, { recursive: true, force: true })
})

it('refuse sans compte, et réserve les comptes à l’administrateur', async () => {
  expect((await anonyme('GET', 'matchs')).statut).toBe(401)
  expect((await autre('GET', 'comptes')).statut).toBe(403)
  expect((await autre('POST', 'comptes/invitations', {})).statut).toBe(403)
  expect((await admin('GET', 'comptes')).corps).toHaveLength(2)
  expect(JSON.stringify((await admin('GET', 'comptes')).corps)).not.toContain('empreinte')
})

it('sépare les matchs de chaque entraîneur, et leurs partages', async () => {
  const m = matchExemple('match-1')
  expect((await admin('PUT', 'matchs/match-1', m)).corps.version).toBe(1)
  expect((await admin('PUT', 'matchs/match-1', m)).statut).toBe(409)
  expect((await autre('GET', 'matchs')).corps).toEqual([])
  expect((await autre('GET', 'matchs/match-1')).statut).toBe(404)
  // Le même identifiant chez un autre entraîneur est un autre match.
  expect((await autre('PUT', 'matchs/match-1', m)).statut).toBe(200)

  const a = m.actions.find((x) => x.camp === 'nous')!.id
  const contenu = { matchId: 'match-1', avecNoms: false, avecEquipe: true, avecAdversaire: false, extraits: [a], jours: 7 }
  const { corps: p } = await admin('POST', 'partages', contenu)
  expect((await anonyme('GET', `public/${p.id}`)).statut).toBe(404)
  expect((await admin('POST', `partages/${p.id}/publier`)).statut).toBe(409)
  expect((await autre('PUT', `partages/${p.id}/extraits/${a}`, new Uint8Array([1]))).statut).toBe(404)
  expect((await admin('PUT', `partages/${p.id}/extraits/${a}`, new Uint8Array([1, 2, 3, 4]))).statut).toBe(204)
  expect((await admin('POST', `partages/${p.id}/publier`)).corps).toMatchObject({ nbExtraits: 1, octets: 4 })

  const vu = await anonyme('GET', `public/${p.id}`)
  expect(vu.corps.extraits).toEqual([a])
  expect(JSON.stringify(vu.corps)).not.toMatch(/Sacha|"camp":"eux"/)
  const clip = await fetch(`${base}/api/public/${p.id}/extraits/${a}.mp4`, { headers: { Range: 'bytes=1-2' } })
  expect([clip.status, clip.headers.get('content-type'), (await clip.arrayBuffer()).byteLength]).toEqual([206, 'video/mp4', 2])

  expect((await autre('DELETE', `partages/${p.id}`)).statut).toBe(404)
  expect((await autre('GET', 'partages?match=match-1')).corps).toEqual([])
  // Un extrait de l'adversaire ne passe pas dans un partage qui ne la contient pas.
  const adverse = m.actions.find((x) => x.camp === 'eux')!.id
  expect((await admin('POST', 'partages', { ...contenu, extraits: [adverse] })).statut).toBe(400)

  expect((await admin('DELETE', 'matchs/match-1')).statut).toBe(204)
  expect((await anonyme('GET', `public/${p.id}`)).statut).toBe(404)
  expect((await autre('GET', 'matchs/match-1')).statut).toBe(200)
})

it('publie les matchs d’une équipe derrière un seul lien', async () => {
  const m = matchExemple('match-2')
  await admin('PUT', 'matchs/match-2', m)
  const [a, b] = m.actions.filter((x) => x.camp === 'nous' && x.joueurId).map((x) => x.id)
  const publier = async (extraits: string[]) => {
    const { corps: p } = await admin('POST', 'partages', { matchId: 'match-2', pourEquipe: true, avecNoms: true, avecAdversaire: true, extraits, jours: 7 })
    for (const x of p.manquants) await admin('PUT', `partages/${p.id}/extraits/${x}`, new Uint8Array([1, 2, 3]))
    expect((await admin('POST', `partages/${p.id}/publier`)).statut).toBe(200)
    return p
  }
  const p1 = await publier([a])
  expect(p1.manquants).toEqual([a])
  const chercher = `liens?equipe=${encodeURIComponent(m.equipe)}`
  const { lien } = (await admin('GET', chercher)).corps
  expect((await autre('GET', chercher)).corps.lien).toBeNull()
  expect(lien).not.toHaveProperty('compteId')

  expect((await anonyme('GET', `public/equipe/${lien.id}`)).corps.matchs).toMatchObject([{ id: 'match-2' }])
  const vu = (await anonyme('GET', `public/equipe/${lien.id}/match-2`)).corps
  expect(vu.extraits).toEqual([a])
  // L'adversaire reste privé, même si on le demande, et la publication n'a pas d'autre adresse.
  expect(JSON.stringify(vu)).not.toContain('"camp":"eux"')
  expect((await anonyme('GET', `public/${p1.id}`)).statut).toBe(404)
  expect((await anonyme('GET', `public/${p1.id}/extraits/${a}.mp4`)).statut).toBe(404)

  // Une mise à jour remplace la publication et reprend l'extrait déjà envoyé.
  const p2 = await publier([a, b])
  expect(p2.manquants).toEqual([b])
  expect((await admin('GET', 'partages?match=match-2')).corps).toHaveLength(1)
  for (const x of [a, b]) expect((await anonyme('GET', `public/equipe/${lien.id}/match-2/extraits/${x}.mp4`)).statut).toBe(200)

  // Le code protège aussi les matchs et les extraits, et ne vaut plus rien une fois changé.
  expect((await autre('PUT', `liens/${lien.id}`, { code: 'pirate' })).statut).toBe(404)
  expect((await admin('PUT', `liens/${lien.id}`, { code: 'smash' })).corps.code).toBe('smash')
  const joueuse = client()
  for (const x of ['', '/match-2', `/match-2/extraits/${a}.mp4`]) expect((await joueuse('GET', `public/equipe/${lien.id}${x}`)).statut).toBe(401)
  const refus = await joueuse('POST', `public/equipe/${lien.id}/code`, { code: 'faux' })
  expect([refus.statut, JSON.stringify(refus.corps).includes('smash')]).toEqual([403, false])
  expect((await joueuse('POST', `public/equipe/${lien.id}/code`, { code: 'smash' })).statut).toBe(204)
  expect((await joueuse('GET', `public/equipe/${lien.id}/match-2`)).statut).toBe(200)
  await admin('PUT', `liens/${lien.id}`, { code: 'autre code' })
  expect((await joueuse('GET', `public/equipe/${lien.id}`)).statut).toBe(401)

  expect((await autre('DELETE', `liens/${lien.id}`)).statut).toBe(404)
  expect((await admin('DELETE', `liens/${lien.id}`)).statut).toBe(204)
  expect((await anonyme('GET', `public/equipe/${lien.id}`)).statut).toBe(404)
  // Un nouveau lien a une nouvelle adresse et retrouve les matchs publiés.
  const { corps: neuf } = await admin('POST', 'liens', { equipe: m.equipe })
  expect(neuf.id).not.toBe(lien.id)
  expect((await anonyme('GET', `public/equipe/${neuf.id}`)).corps.matchs).toHaveLength(1)
  await admin('DELETE', 'matchs/match-2')
  expect((await anonyme('GET', `public/equipe/${neuf.id}`)).corps.matchs).toEqual([])
})

it('refuse les chemins et les matchs invalides', async () => {
  expect((await admin('GET', 'matchs/..%2f..%2fsecret')).statut).toBe(400)
  expect((await admin('PUT', 'matchs/abcd', { id: 'abcd' })).statut).toBe(400)
})

it('change le mot de passe, ferme les anciennes sessions, puis limite les essais', async () => {
  const { corps: liste } = await admin('GET', 'comptes')
  const { corps } = await admin('POST', 'comptes/invitations', { compteId: liste[1].id })
  expect((await anonyme('GET', `invitations/${corps.jeton}`)).corps).toEqual({ identifiant: 'Autre' })
  const nouveau = client()
  await nouveau('POST', `invitations/${corps.jeton}`, { motDePasse: 'nouveau secret' })
  expect((await autre('GET', 'matchs')).statut).toBe(401)
  expect((await nouveau('GET', 'matchs')).corps).toHaveLength(1)
  expect((await autre('POST', 'session', { identifiant: 'autre', motDePasse: 'nouveau secret' })).statut).toBe(204)
  let statut = 0
  for (let i = 0; i < 11; i++) statut = (await anonyme('POST', 'session', { identifiant: 'Admin', motDePasse: 'faux' })).statut
  expect(statut).toBe(429)
})
