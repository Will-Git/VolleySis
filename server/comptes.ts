import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { CompteResume } from '../src/lib/modele.ts'
import { Refus, ecrireJson, enSerie, lireJson, verifierId } from './fichiers.ts'

const scrypt = promisify(scryptCb) as (mdp: string, sel: Buffer, taille: number, o: { N: number }) => Promise<Buffer>
const JOUR = 86_400_000
export const DUREE_SESSION = 30 * JOUR
const DUREE_INVITATION = 7 * JOUR

export interface Compte {
  id: string
  identifiant: string
  admin: boolean
  creeLe: string
  sel: string
  empreinte: string
}
interface Invitation {
  jeton: string
  admin: boolean
  expire: number
  /** Présent pour un nouveau mot de passe sur un compte existant. */
  compteId?: string
}

const normaliser = (x: string) => x.trim().toLowerCase()

/** Un dossier par compte : ses matchs ne sont lus qu'à travers lui. */
export async function ouvrirComptes(racine: string) {
  const dComptes = path.join(racine, 'comptes')
  const dInvitations = path.join(racine, 'invitations')
  await mkdir(dComptes, { recursive: true })
  await mkdir(dInvitations, { recursive: true })

  const fSecret = path.join(racine, 'secret')
  let secret = await readFile(fSecret, 'utf8').catch(() => '')
  if (!secret) {
    secret = randomBytes(32).toString('hex')
    await writeFile(fSecret, secret, { mode: 0o600 })
  }

  const dCompte = (id: string) => path.join(dComptes, verifierId(id))
  const fCompte = (id: string) => path.join(dCompte(id), 'compte.json')
  const fInvitation = (jeton: string) => path.join(dInvitations, `${verifierId(jeton)}.json`)
  const lire = (id: string) => lireJson<Compte>(fCompte(id))
  const tous = async () => (await Promise.all((await readdir(dComptes)).map(lire))).filter((c) => c !== null)

  const calculer = async (mdp: string, sel: string) =>
    (await scrypt(mdp.normalize('NFKC'), Buffer.from(sel, 'hex'), 32, { N: 16384 })).toString('hex')
  const signer = (c: Compte, fin: string) =>
    createHmac('sha256', secret).update(`${c.id}\0${fin}\0${c.empreinte}`).digest('base64url')
  const egal = (a: string, b: string) => {
    const [x, y] = [Buffer.from(a), Buffer.from(b)]
    return x.length === y.length && timingSafeEqual(x, y)
  }

  /** Jeton de session. Il ne vaut plus rien si le mot de passe change. */
  const ouvrirSession = (c: Compte) => {
    const fin = String(Date.now() + DUREE_SESSION)
    return `${c.id}.${fin}.${signer(c, fin)}`
  }
  const lireSession = async (jeton: string | undefined): Promise<Compte | null> => {
    const [id, fin, signature] = jeton?.split('.') ?? []
    if (!signature || !/^[\w-]{4,64}$/.test(id) || !(Number(fin) > Date.now())) return null
    const c = await lire(id)
    return c && egal(signature, signer(c, fin)) ? c : null
  }

  /** Preuve que le code d'un lien d'équipe a été donné. Elle ne vaut plus rien si le code change. */
  const signerLien = (id: string, code: string) => createHmac('sha256', secret).update(`lien\0${id}\0${code}`).digest('base64url')

  const verifier = async (identifiant: string, mdp: string): Promise<Compte | null> => {
    const c = (await tous()).find((x) => normaliser(x.identifiant) === normaliser(identifiant))
    // Le calcul se fait aussi pour un compte inconnu : la durée de réponse ne révèle rien.
    const e = await calculer(mdp, c?.sel ?? '00')
    return c && egal(e, c.empreinte) ? c : null
  }

  const inviter = async (o: { admin?: boolean; compteId?: string } = {}) => {
    const i: Invitation = { jeton: randomBytes(24).toString('base64url'), admin: !!o.admin, expire: Date.now() + DUREE_INVITATION, compteId: o.compteId }
    await ecrireJson(fInvitation(i.jeton), i)
    return i.jeton
  }
  const lireInvitation = async (jeton: string) => {
    const i = await lireJson<Invitation>(fInvitation(jeton))
    if (!i || i.expire < Date.now()) throw new Refus(404, 'Ce lien n’est plus valable. Demande une nouvelle invitation.')
    return i
  }
  /** Crée le compte, ou change le mot de passe. L'invitation ne sert qu'une fois. */
  const accepter = (jeton: string, identifiant: unknown, mdp: unknown) =>
    enSerie('comptes', async () => {
      const i = await lireInvitation(jeton)
      if (typeof mdp !== 'string' || mdp.length < 10 || mdp.length > 200)
        throw new Refus(400, 'Le mot de passe doit contenir au moins 10 caractères.')
      const sel = randomBytes(16).toString('hex')
      const secretCompte = { sel, empreinte: await calculer(mdp, sel) }
      let c: Compte
      if (i.compteId) {
        const actuel = await lire(i.compteId)
        if (!actuel) throw new Refus(404, 'Ce compte n’existe plus.')
        c = { ...actuel, ...secretCompte }
      } else {
        const nom = typeof identifiant === 'string' ? identifiant.trim() : ''
        if (nom.length < 2 || nom.length > 60) throw new Refus(400, 'Choisis un identifiant de 2 à 60 caractères.')
        if ((await tous()).some((x) => normaliser(x.identifiant) === normaliser(nom))) throw new Refus(409, 'Cet identifiant est déjà pris.')
        c = { id: randomBytes(9).toString('base64url'), identifiant: nom, admin: i.admin, creeLe: new Date().toISOString(), ...secretCompte }
      }
      await mkdir(path.join(dCompte(c.id), 'matchs'), { recursive: true })
      await ecrireJson(fCompte(c.id), c)
      await rm(fInvitation(jeton), { force: true })
      return c
    })

  return {
    lire,
    ouvrirSession,
    lireSession,
    signerLien,
    egal,
    verifier,
    inviter,
    accepter,
    detailInvitation: async (jeton: string) => {
      const i = await lireInvitation(jeton)
      return { identifiant: i.compteId ? ((await lire(i.compteId))?.identifiant ?? null) : null }
    },
    vide: async () => (await tous()).length === 0,
    lister: async (): Promise<CompteResume[]> =>
      (await tous())
        .sort((a, b) => a.creeLe.localeCompare(b.creeLe))
        .map(({ id, identifiant, admin, creeLe }) => ({ id, identifiant, admin, creeLe })),
    supprimer: (id: string) => rm(dCompte(id), { recursive: true, force: true }),
    dossierMatchs: (c: Compte) => path.join(dCompte(c.id), 'matchs'),
    nettoyer: async () => {
      for (const f of await readdir(dInvitations)) {
        const i = await lireJson<Invitation>(path.join(dInvitations, f))
        if (i && i.expire < Date.now()) await rm(path.join(dInvitations, f), { force: true })
      }
    },
  }
}
