import express, { type NextFunction, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { preparerPartage, resumer, validerMatch, type AnalysePartagee, type Match, type Partage } from '../src/lib/modele.ts'
import { DUREE_SESSION, ouvrirComptes, type Compte } from './comptes.ts'
import { Refus, ecrireJson, enSerie, lireJson, verifierId as id } from './fichiers.ts'

const JOUR = 86_400_000
const TAILLE_MAX_EXTRAIT = 100 * 1024 * 1024
const EXTRAITS_MAX = 200

/** Un partage tel qu'il est rangé sur le disque. */
interface FichePartage extends Omit<Partage, 'nbExtraits' | 'octets'> {
  compteId: string
  analyse: AnalysePartagee
}

export async function creerApplication({ dossier }: { dossier: string }) {
  const racine = path.resolve(dossier)
  const dPartages = path.join(racine, 'partages')
  await mkdir(dPartages, { recursive: true })
  const comptes = await ouvrirComptes(racine)

  const fMatch = (c: Compte, i: string) => path.join(comptes.dossierMatchs(c), `${i}.json`)
  const dPartage = (i: string) => path.join(dPartages, i)
  const fPartage = (i: string) => path.join(dPartage(i), 'partage.json')
  const fExtrait = (i: string, a: string) => path.join(dPartage(i), `${a}.mp4`)

  const poserCookie = (req: Request, res: Response, valeur: string, maxAge: number) =>
    res.cookie('volleysis', valeur, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge, path: '/' })
  const compteDe = (req: Request) => comptes.lireSession(/(?:^|;\s*)volleysis=([^;]+)/.exec(req.headers.cookie ?? '')?.[1])
  /** Compte connecté, vérifié par le garde placé devant les routes privées. */
  const moi = (res: Response) => res.locals.compte as Compte

  const echecs = new Map<string, { n: number; fin: number }>()
  const compterEssai = (req: Request) => {
    const maintenant = Date.now()
    for (const [k, v] of echecs) if (v.fin < maintenant) echecs.delete(k)
    const e = echecs.get(req.ip ?? '') ?? { n: 0, fin: maintenant + 15 * 60_000 }
    if (e.n >= 10) throw new Refus(429, 'Trop d’essais. Réessaie dans quelques minutes.')
    echecs.set(req.ip ?? '', { ...e, n: e.n + 1 })
  }

  // --- Partages

  const decrire = async (p: FichePartage): Promise<Partage> => {
    const { analyse: _, compteId: __, ...reste } = p
    const clips = (await readdir(dPartage(p.id))).filter((f) => f.endsWith('.mp4'))
    const tailles = await Promise.all(clips.map((f) => stat(path.join(dPartage(p.id), f)).then((s) => s.size)))
    return { ...reste, nbExtraits: clips.length, octets: tailles.reduce((a, b) => a + b, 0) }
  }
  const lirePartage = async (i: string) => {
    const p = await lireJson<FichePartage>(fPartage(i))
    if (!p) throw new Refus(404, 'Ce partage n’existe pas ou a été supprimé.')
    return p
  }
  /** Le partage, seulement s'il appartient au compte connecté. */
  const monPartage = async (req: Request, res: Response) => {
    const p = await lirePartage(id(req.params.id))
    if (p.compteId !== moi(res).id) throw new Refus(404, 'Ce partage n’existe pas ou a été supprimé.')
    return p
  }
  const supprimerPartages = async (concerne: (p: FichePartage) => boolean) => {
    for (const p of await tousPartages()) if (concerne(p)) await rm(dPartage(p.id), { recursive: true, force: true })
  }
  const expire = (p: FichePartage) => !!p.extraitsExpirentLe && Date.parse(p.extraitsExpirentLe) <= Date.now()
  const tousPartages = async () => {
    const l = await Promise.all((await readdir(dPartages)).map((i) => lireJson<FichePartage>(fPartage(i))))
    return l.filter((p) => p !== null)
  }

  /** Efface les extraits expirés et les partages abandonnés pendant l'envoi. */
  async function nettoyer() {
    await comptes.nettoyer()
    for (const p of await tousPartages()) {
      if (!p.pret && Date.parse(p.creeLe) < Date.now() - JOUR) {
        await rm(dPartage(p.id), { recursive: true, force: true })
      } else if (expire(p)) {
        for (const f of await readdir(dPartage(p.id)))
          if (f.endsWith('.mp4')) await rm(path.join(dPartage(p.id), f), { force: true })
      }
    }
  }

  // --- Application

  const app = express()
  app.disable('x-powered-by')
  // Le reverse proxy (Caddy, Nginx) est sur la même machine ou le même réseau Docker.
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

  const petit = express.json({ limit: '2kb' })
  api.get('/session', async (req, res) => {
    const c = await compteDe(req)
    res.json(c ? { connecte: true, identifiant: c.identifiant, admin: c.admin } : { connecte: false })
  })
  api.post('/session', petit, async (req, res) => {
    const { identifiant, motDePasse } = req.body ?? {}
    compterEssai(req)
    const c = typeof identifiant === 'string' && typeof motDePasse === 'string' && motDePasse.length <= 200 ? await comptes.verifier(identifiant, motDePasse) : null
    if (!c) throw new Refus(401, 'Identifiant ou mot de passe incorrect.')
    echecs.delete(req.ip ?? '')
    poserCookie(req, res, comptes.ouvrirSession(c), DUREE_SESSION)
    res.status(204).end()
  })
  api.delete('/session', (req, res) => {
    poserCookie(req, res, '', 0)
    res.status(204).end()
  })
  api.get('/invitations/:jeton', async (req, res) => void res.json(await comptes.detailInvitation(id(req.params.jeton))))
  api.post('/invitations/:jeton', petit, async (req, res) => {
    const c = await comptes.accepter(id(req.params.jeton), req.body?.identifiant, req.body?.motDePasse)
    poserCookie(req, res, comptes.ouvrirSession(c), DUREE_SESSION)
    res.status(204).end()
  })

  // Public : uniquement avec un lien de partage
  api.get('/public/:id', async (req, res) => {
    const p = await lirePartage(id(req.params.id))
    if (!p.pret) throw new Refus(404, 'Ce partage n’existe pas ou a été supprimé.')
    res.json({ ...p.analyse, extraits: expire(p) ? [] : p.analyse.extraits })
  })
  api.get('/public/:id/extraits/:nom', async (req, res, next) => {
    const p = await lirePartage(id(req.params.id))
    const a = id(req.params.nom.replace(/\.mp4$/, ''))
    if (!p.pret || expire(p) || !p.analyse.extraits.includes(a)) throw new Refus(404, 'Cet extrait n’est plus disponible.')
    res.set('Cache-Control', 'private, max-age=3600')
    res.sendFile(fExtrait(p.id, a), { cacheControl: false }, (e) => e && !res.headersSent && next(new Refus(404, 'Cet extrait n’est plus disponible.')))
  })

  // Tout le reste demande un compte
  api.use(async (req, res, next) => {
    res.locals.compte = await compteDe(req)
    next(res.locals.compte ? undefined : new Refus(401, 'Connecte-toi pour continuer.'))
  })

  const reserveAdmin = (_req: Request, res: Response, next: NextFunction) =>
    next(moi(res).admin ? undefined : new Refus(403, 'Réservé à l’administrateur.'))
  api.get('/comptes', reserveAdmin, async (_req, res) => void res.json(await comptes.lister()))
  api.post('/comptes/invitations', reserveAdmin, petit, async (req, res) => {
    const compteId = req.body?.compteId === undefined ? undefined : id(req.body.compteId)
    if (compteId && !(await comptes.lire(compteId))) throw new Refus(404, 'Ce compte n’existe plus.')
    res.status(201).json({ jeton: await comptes.inviter({ compteId }) })
  })
  api.delete('/comptes/:id', reserveAdmin, async (req, res) => {
    const i = id(req.params.id)
    if (i === moi(res).id) throw new Refus(400, 'Tu ne peux pas supprimer ton propre compte.')
    await supprimerPartages((p) => p.compteId === i)
    await comptes.supprimer(i)
    res.status(204).end()
  })

  api.get('/matchs', async (_req, res) => {
    const dMatchs = comptes.dossierMatchs(moi(res))
    const noms = (await readdir(dMatchs)).filter((f) => f.endsWith('.json'))
    const l = await Promise.all(noms.map((f) => lireJson<Match>(path.join(dMatchs, f))))
    res.json(l.filter((m) => m !== null).map(resumer))
  })
  api.get('/matchs/:id', async (req, res) => {
    const m = await lireJson<Match>(fMatch(moi(res), id(req.params.id)))
    if (!m) throw new Refus(404, 'Ce match n’existe pas.')
    res.json(m)
  })
  api.put('/matchs/:id', express.json({ limit: '10mb' }), async (req, res) => {
    const i = id(req.params.id)
    let m: Match
    try {
      m = validerMatch(req.body)
    } catch (e) {
      throw new Refus(400, (e as Error).message)
    }
    if (m.id !== i) throw new Refus(400, 'Identifiant invalide.')
    const suite = await enSerie(`${moi(res).id}/${i}`, async () => {
      const actuel = await lireJson<Match>(fMatch(moi(res), i))
      if ((actuel?.version ?? 0) !== m.version)
        throw new Refus(409, 'Ce match a été modifié ailleurs. Recharge la page pour reprendre la dernière version.')
      const suivant = { ...m, version: m.version + 1, modifieLe: new Date().toISOString() }
      await ecrireJson(fMatch(moi(res), i), suivant)
      return { version: suivant.version, modifieLe: suivant.modifieLe }
    })
    res.json(suite)
  })
  api.delete('/matchs/:id', async (req, res) => {
    const i = id(req.params.id)
    await enSerie(`${moi(res).id}/${i}`, async () => {
      await supprimerPartages((p) => p.compteId === moi(res).id && p.matchId === i)
      await rm(fMatch(moi(res), i), { force: true })
    })
    res.status(204).end()
  })

  api.get('/partages', async (req, res) => {
    const m = id(req.query.match)
    const l = (await tousPartages()).filter((p) => p.compteId === moi(res).id && p.matchId === m && p.pret)
    l.sort((a, b) => b.creeLe.localeCompare(a.creeLe))
    res.json(await Promise.all(l.map(decrire)))
  })
  api.post('/partages', express.json({ limit: '100kb' }), async (req, res) => {
    const { extraits, jours } = req.body ?? {}
    const contenu = {
      avecNoms: req.body?.avecNoms === true,
      avecEquipe: req.body?.avecEquipe === true,
      avecAdversaire: req.body?.avecAdversaire === true,
    }
    if (!contenu.avecEquipe && !contenu.avecAdversaire) throw new Refus(400, 'Choisis au moins une équipe à partager.')
    const m = await lireJson<Match>(fMatch(moi(res), id(req.body?.matchId)))
    if (!m) throw new Refus(404, 'Ce match n’existe pas.')
    if (!Array.isArray(extraits) || extraits.length > EXTRAITS_MAX)
      throw new Refus(400, `Un partage contient au plus ${EXTRAITS_MAX} extraits.`)
    const analyse = preparerPartage(m, contenu)
    const connus = new Set(analyse.actions.map((a) => a.id))
    if (!extraits.every((a) => typeof a === 'string' && connus.has(a))) throw new Refus(400, 'Extrait inconnu.')
    if (jours !== null && !(Number.isInteger(jours) && jours >= 1 && jours <= 3650))
      throw new Refus(400, 'Durée invalide.')
    const p: FichePartage = {
      id: randomBytes(16).toString('base64url'),
      compteId: moi(res).id,
      matchId: m.id,
      creeLe: new Date().toISOString(),
      avecExtraits: extraits.length > 0,
      ...contenu,
      extraitsExpirentLe: extraits.length && jours ? new Date(Date.now() + jours * JOUR).toISOString() : null,
      pret: false,
      analyse: { ...analyse, extraits },
    }
    await mkdir(dPartage(p.id))
    await ecrireJson(fPartage(p.id), p)
    res.status(201).json(await decrire(p))
  })
  api.put('/partages/:id/extraits/:action', async (req, res) => {
    const p = await monPartage(req, res)
    const a = id(req.params.action)
    if (p.pret || !p.analyse.extraits.includes(a)) throw new Refus(400, 'Extrait inattendu.')
    if (Number(req.headers['content-length'] ?? 0) > TAILLE_MAX_EXTRAIT) throw new Refus(413, 'Cet extrait est trop lourd.')
    const tmp = `${fExtrait(p.id, a)}.tmp`
    let recu = 0
    const limite = new Transform({
      transform(bout: Buffer, _enc, suite) {
        recu += bout.length
        suite(recu > TAILLE_MAX_EXTRAIT ? new Refus(413, 'Cet extrait est trop lourd.') : null, bout)
      },
    })
    try {
      await pipeline(req, limite, createWriteStream(tmp, { mode: 0o600 }))
      await rename(tmp, fExtrait(p.id, a))
    } catch (e) {
      await rm(tmp, { force: true })
      throw e
    }
    res.status(204).end()
  })
  api.post('/partages/:id/publier', async (req, res) => {
    const p = await monPartage(req, res)
    const recus = new Set(await readdir(dPartage(p.id)))
    if (!p.analyse.extraits.every((a) => recus.has(`${a}.mp4`))) throw new Refus(409, 'Il manque des extraits.')
    p.pret = true
    await ecrireJson(fPartage(p.id), p)
    res.json(await decrire(p))
  })
  api.delete('/partages/:id', async (req, res) => {
    await rm(dPartage((await monPartage(req, res)).id), { recursive: true, force: true })
    res.status(204).end()
  })
  api.use((_req, _res, next) => next(new Refus(404, 'Adresse inconnue.')))

  app.use('/api', api)
  const site = path.resolve(import.meta.dirname, '../dist')
  app.use('/assets', express.static(path.join(site, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
  app.use(express.static(site, { cacheControl: false, setHeaders: (res) => void res.set('Cache-Control', 'no-cache') }))

  app.use((e: Error & { statut?: number; status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(e)
    const statut = e.statut ?? e.status ?? 500
    if (statut >= 500) console.error(e)
    res.status(statut).json({ erreur: e instanceof Refus ? e.message : statut >= 500 ? 'Erreur du serveur.' : 'Demande invalide.' })
  })
  return { app, comptes, nettoyer }
}
