import express, { type NextFunction, type Request, type Response } from 'express'
import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { link, mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { memeEquipe, preparerPartage, resumer, validerMatch, type AnalysePartagee, type EquipePartagee, type LienEquipe, type Match, type Partage } from '../src/lib/modele.ts'
import { DUREE_SESSION, ouvrirComptes, type Compte } from './comptes.ts'
import { Refus, ecrireJson, enSerie, lireJson, verifierId as id } from './fichiers.ts'

const JOUR = 86_400_000
const TAILLE_MAX_EXTRAIT = 100 * 1024 * 1024
const EXTRAITS_MAX = 200

/** Un partage tel qu'il est rangé sur le disque. */
interface FichePartage extends Omit<Partage, 'nbExtraits' | 'octets'> {
  compteId: string
  /** Secondes gardées autour de chaque action : un extrait n'est repris que si elles n'ont pas changé. */
  fenetre: string
  analyse: AnalysePartagee
}
type FicheLien = LienEquipe & { compteId: string }

export async function creerApplication({ dossier }: { dossier: string }) {
  const racine = path.resolve(dossier)
  const dPartages = path.join(racine, 'partages')
  const dLiens = path.join(racine, 'liens')
  await mkdir(dPartages, { recursive: true })
  await mkdir(dLiens, { recursive: true })
  const comptes = await ouvrirComptes(racine)

  const fMatch = (c: Compte, i: string) => path.join(comptes.dossierMatchs(c), `${i}.json`)
  const dPartage = (i: string) => path.join(dPartages, i)
  const fPartage = (i: string) => path.join(dPartage(i), 'partage.json')
  const fExtrait = (i: string, a: string) => path.join(dPartage(i), `${a}.mp4`)

  const poserCookie = (req: Request, res: Response, valeur: string, maxAge: number) =>
    res.cookie('volleysis', valeur, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge, path: '/' })
  const cookie = (req: Request, nom: string) =>
    (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${nom}=`))?.slice(nom.length + 1)
  const compteDe = (req: Request) => comptes.lireSession(cookie(req, 'volleysis'))
  /** Compte connecté, vérifié par le garde placé devant les routes privées. */
  const moi = (res: Response) => res.locals.compte as Compte

  const echecs = new Map<string, { n: number; fin: number }>()
  /** Limite les essais de mot de passe ou de code, par adresse et par cible. Rend de quoi effacer le compteur. */
  const compterEssai = (req: Request, cible = '') => {
    const cle = `${req.ip} ${cible}`
    const maintenant = Date.now()
    for (const [k, v] of echecs) if (v.fin < maintenant) echecs.delete(k)
    const e = echecs.get(cle) ?? { n: 0, fin: maintenant + 15 * 60_000 }
    if (e.n >= 10) throw new Refus(429, 'Trop d’essais. Réessaie dans quelques minutes.')
    echecs.set(cle, { ...e, n: e.n + 1 })
    return () => void echecs.delete(cle)
  }

  // --- Partages

  const decrire = async (p: FichePartage): Promise<Partage> => {
    const { analyse: _, compteId: __, fenetre: ___, ...reste } = p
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

  // --- Lien d'équipe

  const fLien = (i: string) => path.join(dLiens, `${i}.json`)
  const tousLiens = async () => {
    const l = await Promise.all((await readdir(dLiens)).filter((f) => f.endsWith('.json')).map((f) => lireJson<FicheLien>(path.join(dLiens, f))))
    return l.filter((x) => x !== null)
  }
  const lienDe = async (compteId: string, equipe: string) =>
    (await tousLiens()).find((l) => l.compteId === compteId && memeEquipe(l.equipe, equipe)) ?? null
  const publics = ({ compteId: _, ...l }: FicheLien): LienEquipe => l
  const creerLien = (compteId: string, equipe: string) =>
    enSerie(`liens/${compteId}`, async () => {
      const existant = await lienDe(compteId, equipe)
      if (existant) return existant
      const l: FicheLien = { id: randomBytes(16).toString('base64url'), compteId, equipe, creeLe: new Date().toISOString(), code: '' }
      await ecrireJson(fLien(l.id), l)
      return l
    })
  const monLien = async (req: Request, res: Response) => {
    const l = await lireJson<FicheLien>(fLien(id(req.params.id)))
    if (l?.compteId !== moi(res).id) throw new Refus(404, 'Ce lien n’existe plus.')
    return l
  }
  const lireLienPublic = async (req: Request) => {
    const l = await lireJson<FicheLien>(fLien(id(req.params.id)))
    if (!l) throw new Refus(404, 'Ce lien n’existe pas ou a été désactivé.')
    return l
  }
  /** Le lien, si aucun code n'est demandé ou si le bon code a été donné. */
  const lienOuvert = async (req: Request) => {
    const l = await lireLienPublic(req)
    if (l.code && !comptes.egal(cookie(req, `equipe-${l.id}`) ?? '', comptes.signerLien(l.id, l.code)))
      throw new Refus(401, 'Ce lien demande un code. Ton entraîneur peut te le donner.')
    return l
  }
  const publiesPour = async (l: FicheLien) =>
    (await tousPartages()).filter((p) => p.pourEquipe && p.pret && p.compteId === l.compteId && memeEquipe(p.analyse.equipe, l.equipe))
  const publiePour = async (req: Request) => {
    const [l, m] = [await lienOuvert(req), id(req.params.match)]
    const p = (await publiesPour(l)).find((x) => x.matchId === m)
    if (!p) throw new Refus(404, 'Ce match n’est plus partagé.')
    return p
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
    const oublier = compterEssai(req)
    const c = typeof identifiant === 'string' && typeof motDePasse === 'string' && motDePasse.length <= 200 ? await comptes.verifier(identifiant, motDePasse) : null
    if (!c) throw new Refus(401, 'Identifiant ou mot de passe incorrect.')
    oublier()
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
  const analyseDe = (p: FichePartage): AnalysePartagee => ({ ...p.analyse, extraits: expire(p) ? [] : p.analyse.extraits })
  const envoyerExtrait = (p: FichePartage, nom: unknown, res: Response, next: NextFunction) => {
    const a = id(String(nom).replace(/\.mp4$/, ''))
    if (expire(p) || !p.analyse.extraits.includes(a)) throw new Refus(404, 'Cet extrait n’est plus disponible.')
    res.set('Cache-Control', 'private, max-age=3600')
    res.sendFile(fExtrait(p.id, a), { cacheControl: false }, (e) => e && !res.headersSent && next(new Refus(404, 'Cet extrait n’est plus disponible.')))
  }
  const partagePublic = async (req: Request) => {
    const p = await lirePartage(id(req.params.id))
    if (!p.pret || p.pourEquipe) throw new Refus(404, 'Ce partage n’existe pas ou a été supprimé.')
    return p
  }
  api.get('/public/equipe/:id', async (req, res) => {
    const l = await lienOuvert(req)
    const vue: EquipePartagee = {
      equipe: l.equipe,
      matchs: (await publiesPour(l))
        .map((p) => ({ id: p.matchId, date: p.analyse.date, adversaire: p.analyse.adversaire, sets: p.analyse.sets }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    }
    res.json(vue)
  })
  api.post('/public/equipe/:id/code', petit, async (req, res) => {
    const l = await lireLienPublic(req)
    const oublier = compterEssai(req, l.id)
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (!comptes.egal(comptes.signerLien(l.id, code), comptes.signerLien(l.id, l.code))) throw new Refus(403, 'Ce code n’est pas le bon.')
    oublier()
    res.cookie(`equipe-${l.id}`, comptes.signerLien(l.id, l.code), { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: 180 * JOUR, path: '/' })
    res.status(204).end()
  })
  api.get('/public/equipe/:id/:match', async (req, res) => void res.json(analyseDe(await publiePour(req))))
  api.get('/public/equipe/:id/:match/extraits/:nom', async (req, res, next) => envoyerExtrait(await publiePour(req), req.params.nom, res, next))
  api.get('/public/:id', async (req, res) => void res.json(analyseDe(await partagePublic(req))))
  api.get('/public/:id/extraits/:nom', async (req, res, next) => envoyerExtrait(await partagePublic(req), req.params.nom, res, next))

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
    for (const l of await tousLiens()) if (l.compteId === i) await rm(fLien(l.id), { force: true })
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
    const pourEquipe = req.body?.pourEquipe === true
    // Le lien de l'équipe ne contient jamais l'analyse de l'adversaire.
    const contenu = {
      avecNoms: req.body?.avecNoms === true,
      avecEquipe: pourEquipe || req.body?.avecEquipe === true,
      avecAdversaire: !pourEquipe && req.body?.avecAdversaire === true,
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
      pourEquipe,
      versionMatch: m.version,
      fenetre: `${m.reglages.avant}/${m.reglages.apres}`,
      analyse: { ...analyse, extraits },
    }
    await mkdir(dPartage(p.id))
    await ecrireJson(fPartage(p.id), p)
    // Une mise à jour reprend les extraits déjà envoyés dont le moment n'a pas changé.
    const ancien = pourEquipe
      ? (await tousPartages()).find((x) => x.pourEquipe && x.pret && !expire(x) && x.compteId === p.compteId && x.matchId === p.matchId && x.fenetre === p.fenetre)
      : undefined
    const moments = new Map(ancien?.analyse.actions.map((a) => [a.id, `${a.video ?? 0}/${a.t}`]))
    const manquants: string[] = []
    for (const a of analyse.actions) {
      if (!extraits.includes(a.id)) continue
      const repris = moments.get(a.id) === `${a.video ?? 0}/${a.t}` && (await link(fExtrait(ancien!.id, a.id), fExtrait(p.id, a.id)).then(() => true, () => false))
      if (!repris) manquants.push(a.id)
    }
    res.status(201).json({ ...(await decrire(p)), manquants })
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
    if (p.pourEquipe) {
      await creerLien(p.compteId, p.analyse.equipe)
      await supprimerPartages((x) => x.pourEquipe && x.id !== p.id && x.compteId === p.compteId && x.matchId === p.matchId)
    }
    res.json(await decrire(p))
  })
  api.delete('/partages/:id', async (req, res) => {
    await rm(dPartage((await monPartage(req, res)).id), { recursive: true, force: true })
    res.status(204).end()
  })

  api.get('/liens', async (req, res) => {
    const l = await lienDe(moi(res).id, String(req.query.equipe ?? ''))
    res.json({ lien: l && publics(l) })
  })
  api.post('/liens', petit, async (req, res) => {
    const equipe = typeof req.body?.equipe === 'string' ? req.body.equipe.trim() : ''
    if (!equipe || equipe.length > 200) throw new Refus(400, 'Équipe invalide.')
    res.status(201).json(publics(await creerLien(moi(res).id, equipe)))
  })
  api.put('/liens/:id', petit, async (req, res) => {
    const l = await monLien(req, res)
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : ''
    if (code && (code.length < 4 || code.length > 40)) throw new Refus(400, 'Le code doit contenir de 4 à 40 caractères.')
    await ecrireJson(fLien(l.id), { ...l, code })
    res.json(publics({ ...l, code }))
  })
  api.delete('/liens/:id', async (req, res) => {
    await rm(fLien((await monLien(req, res)).id), { force: true })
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
