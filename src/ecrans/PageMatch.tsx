import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnalyseAdverse } from '../composants/AnalyseAdverse.tsx'
import { Confirmer } from '../composants/Confirmer.tsx'
import { Extraits } from '../composants/Extraits.tsx'
import { FormMatch } from '../composants/FormMatch.tsx'
import { Logo } from '../composants/Logo.tsx'
import { ListeActions } from '../composants/ListeActions.tsx'
import { Saisie } from '../composants/Saisie.tsx'
import { Statistiques } from '../composants/Statistiques.tsx'
import { Composition, OngletsVideos, ReglerVideos } from '../composants/Videos.tsx'
import { octets } from '../lib/format.ts'
import { ajouterVideos, chrono, compositionDe, passage, scores, setPour, surLeTerrain, type Action, type Camp, type Joueur, type Video } from '../lib/modele.ts'
import type { ActionSaisie } from '../lib/saisie.ts'
import { ESSAI, matchs, videos } from '../lib/stockage.ts'
import { telecharger } from '../lib/telecharger.ts'
import { useMatch } from '../lib/useMatch.ts'
import { Commandes } from '../composants/Commandes.tsx'

type Onglet = 'saisie' | 'stats' | 'adversaire' | 'extraits'
const ETATS = { enregistre: 'Enregistré', en_cours: 'Enregistrement…', erreur: 'Non enregistré, nouvel essai…', conflit: 'Modifié ailleurs' }

export function PageMatch({ id }: { id: string }) {
  const { match, etat, erreur, modifier, sauver } = useMatch(id)
  const [onglet, setOnglet] = useState<Onglet>('saisie')
  const [edition, setEdition] = useState(false)
  const [fichiers, setFichiers] = useState<Record<string, File>>({})
  const [connues, setConnues] = useState<Record<string, FileSystemFileHandle>>({})
  const [url, setUrl] = useState('')
  const [alerteVideo, setAlerteVideo] = useState('')
  /** Vidéo affichée, par identifiant : son rang change si on en ajoute une avant elle. */
  const [videoId, setVideoId] = useState('')
  const [dialogue, setDialogue] = useState<'videos' | 'composition' | null>(null)
  const [lecture, setLecture] = useState<{ titre: string; actions: Action[]; i: number } | null>(null)
  const [derniere, setDerniere] = useState<string | null>(null)
  const [emplacementTerrain, setEmplacementTerrain] = useState<HTMLElement | null>(null)
  const [, rafraichir] = useState(0)
  const video = useRef<HTMLVideoElement>(null)
  const choix = useRef<HTMLInputElement>(null)
  /** Où aller dans la vidéo qui se charge. */
  const attente = useRef<{ t: number; jouer: boolean } | null>(null)
  const positions = useRef<Record<string, number>>({})

  const liste = match?.videos ?? []
  const iv = Math.max(0, liste.findIndex((v) => v.id === videoId))
  const courante = liste[iv]
  const fichier = courante && fichiers[courante.id]

  // Retrouve les vidéos déjà ouvertes une fois, et rouvre celles que le navigateur autorise encore.
  const ids = liste.map((v) => v.id).join()
  useEffect(() => {
    let vivant = true
    for (const videoId of ids.split(',').filter(Boolean)) void videos.retrouver(id, videoId).then(async (h) => {
      if (!h || !vivant) return
      setConnues((c) => ({ [videoId]: h, ...c }))
      const permise = await (h as FileSystemFileHandle & { queryPermission(o: object): Promise<PermissionState> }).queryPermission({ mode: 'read' })
      if (permise !== 'granted') return
      const f = await h.getFile()
      if (vivant) setFichiers((x) => ({ [videoId]: f, ...x }))
    }).catch(() => {})
    return () => void (vivant = false)
  }, [id, ids])
  useEffect(() => {
    if (!fichier) return setUrl('')
    const u = URL.createObjectURL(fichier)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [fichier])
  useEffect(() => {
    if (match) document.title = `${match.equipe} – ${match.adversaire}`
  }, [match?.equipe, match?.adversaire])

  const montrer = (i: number) => {
    const v = liste[i]
    if (!v || i === iv) return
    if (courante && video.current) positions.current[courante.id] = video.current.currentTime
    attente.current ??= { t: positions.current[v.id] ?? 0, jouer: false }
    setAlerteVideo('')
    setVideoId(v.id)
  }
  /** Range les fichiers choisis : une vidéo connue se rouvre, les autres s'ajoutent au match. */
  const recevoir = (recus: { fichier: File; poignee?: FileSystemFileHandle }[], cible?: Video) => {
    if (!match || !recus.length) return
    setAlerteVideo('')
    const places = recus.map((r) => {
      const connue = match.videos.find((v) => v.nom === r.fichier.name && v.taille === r.fichier.size)
      return { ...r, id: connue?.id ?? (cible && recus.length === 1 ? cible.id : crypto.randomUUID()) }
    })
    const seule = places.length === 1 ? places[0] : null
    if (cible && seule?.id === cible.id && seule.fichier.size !== cible.taille) {
      const notees = match.actions.some((a) => (a.video ?? 0) === iv)
      if (notees) setAlerteVideo(`Ce fichier n’est pas celui utilisé pour la saisie (${cible.nom}, ${octets(cible.taille)}). Les moments notés peuvent être décalés.`)
      else modifier((m) => ({ ...m, videos: m.videos.map((v) => (v.id === cible.id ? { ...v, nom: seule.fichier.name, taille: seule.fichier.size } : v)) }))
    }
    const nouvelles = places.filter((p) => !match.videos.some((v) => v.id === p.id))
    if (nouvelles.length) modifier((m) => ajouterVideos(m, nouvelles.map((p) => ({ id: p.id, nom: p.fichier.name, taille: p.fichier.size }))))
    setFichiers((x) => ({ ...x, ...Object.fromEntries(places.map((p) => [p.id, p.fichier])) }))
    for (const p of places) if (p.poignee) void videos.memoriser(id, p.id, p.poignee)
    // Une vidéo ajoutée seule s'affiche ; plusieurs à la fois laissent la première sous les yeux.
    if (seule && match.videos.length) {
      if (courante && video.current) positions.current[courante.id] = video.current.currentTime
      setVideoId(seule.id)
    }
  }
  const cibleChoix = useRef<Video | undefined>(undefined)
  const choisir = async (cible?: Video) => {
    cibleChoix.current = cible
    const selecteur = (window as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker
    if (!selecteur) return choix.current!.click()
    try {
      const l = await selecteur({ multiple: true, types: [{ description: 'Vidéo', accept: { 'video/*': ['.mp4', '.mov', '.m4v', '.mkv', '.webm'] } }] })
      recevoir(await Promise.all(l.map(async (poignee) => ({ fichier: await poignee.getFile(), poignee }))), cible)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') choix.current!.click()
    }
  }
  const aRouvrir = liste.filter((v) => connues[v.id] && !fichiers[v.id])
  const rouvrir = async () => {
    // Le navigateur demande l'accès une vidéo à la fois : celle qui est affichée passe en premier.
    for (const v of [...aRouvrir].sort((a, b) => Number(b.id === courante?.id) - Number(a.id === courante?.id))) {
      try {
        const h = connues[v.id] as FileSystemFileHandle & { requestPermission(o: object): Promise<PermissionState> }
        if ((await h.requestPermission({ mode: 'read' })) !== 'granted') return
        const f = await h.getFile()
        setFichiers((x) => ({ ...x, [v.id]: f }))
      } catch (e) {
        // Une nouvelle demande d'accès peut exiger un autre clic : la vidéo reste proposée.
        if ((e as Error).name === 'SecurityError') return
        setConnues(({ [v.id]: _, ...reste }) => reste)
        setAlerteVideo(`${v.nom} a été déplacée ou supprimée. Choisis-la à nouveau.`)
      }
    }
  }

  const reglages = match?.reglages
  const placer = (a: Action) => {
    if (!reglages) return
    const { debut } = passage(a, reglages)
    const i = a.video ?? 0
    attente.current = { t: debut, jouer: true }
    if (i !== iv) return montrer(i)
    const v = video.current
    if (!v || !v.readyState) return
    attente.current = null
    v.currentTime = debut
    v.play().catch(() => {})
  }
  const chargee = () => {
    const [v, ou] = [video.current!, attente.current]
    attente.current = null
    if (!ou) return
    v.currentTime = ou.t
    if (ou.jouer) v.play().catch(() => {})
  }

  const jouer = (actions: Action[], titre: string) => {
    const l = chrono(actions)
    setLecture({ titre, actions: l, i: 0 })
    if (l[0]) placer(l[0])
  }
  const aller = (i: number) => {
    if (!lecture?.actions[i]) return
    setLecture({ ...lecture, i })
    placer(lecture.actions[i])
  }
  const suivre = () => {
    const v = video.current
    const a = lecture?.actions[lecture.i]
    if (!v || !a || v.seeking || !match || attente.current || (a.video ?? 0) !== iv) return
    const { debut, fin } = passage(a, match.reglages, v.duration)
    // La personne s'est déplacée elle-même dans la vidéo : on arrête l'enchaînement.
    if (v.currentTime < debut - 1.5 || v.currentTime > fin + 1.5) setLecture(null)
    else if (v.currentTime >= fin && !v.paused) {
      if (lecture.i + 1 < lecture.actions.length) aller(lecture.i + 1)
      else v.pause()
    }
  }

  const noter = useCallback((saisie: ActionSaisie, t: number, camp: Camp, set: number | null) => {
    const nouvelle = crypto.randomUUID()
    modifier((m) => {
      const commun = { id: nouvelle, t: Math.round(t * 100) / 100, ...(iv && { video: iv }), set: set ?? setPour({ t, video: iv }, m) }
      if (saisie.type === 'changement') {
        const joueuse = (n: number) => m.joueurs.find((j) => j.numero === n)!.id
        return { ...m, actions: [...m.actions, { ...commun, camp: 'nous', type: 'changement', joueurId: joueuse(saisie.entre), sortante: joueuse(saisie.sort), resultat: null }] }
      }
      if (!('numero' in saisie))
        return { ...m, actions: [...m.actions, { ...commun, camp: 'nous', type: saisie.type, joueurId: null, resultat: null }] }
      const { numero, ...geste } = saisie
      const effectif = camp === 'nous' ? m.joueurs : m.joueursAdverses
      const connue = effectif.find((j) => j.numero === numero)
      // Une adversaire s'ajoute à l'effectif la première fois qu'on note son numéro.
      const ajout: Joueur[] = connue || numero === null ? [] : [{ id: crypto.randomUUID(), numero, nom: '', poste: '' }]
      return {
        ...m,
        joueursAdverses: [...m.joueursAdverses, ...ajout].sort((a, b) => a.numero - b.numero),
        actions: [...m.actions, { ...commun, camp, ...geste, joueurId: (connue ?? ajout[0])?.id ?? null }],
      }
    })
    setDerniere(nouvelle)
  }, [modifier, iv])
  const annuler = useCallback(() => {
    // Les actions sont rangées dans l'ordre de saisie : la dernière du tableau est la dernière notée.
    modifier((m) => ({ ...m, actions: m.actions.slice(0, -1) }))
    setDerniere(null)
  }, [modifier])

  const sets = useMemo(() => scores(match?.actions ?? []), [match?.actions])

  if (erreur) return <p className="centre alerte">{erreur} <a href="#/">Retour aux matchs</a></p>
  if (!match) return null

  const supprimer = async () => {
    await sauver().catch(() => {})
    await matchs.supprimer(id)
    await videos.oublier(id)
    location.hash = '#/'
  }
  const garder = (liste: Action[]) => {
    const ids = new Set(liste.map((a) => a.id))
    modifier((m) => ({ ...m, actions: m.actions.map((a) => (ids.has(a.id) ? { ...a, extrait: true } : a)) }))
  }
  const ici = { t: video.current?.currentTime ?? 0, video: iv }
  const setIci = setPour(ici, match)
  const nbExtraits = match.actions.filter((a) => a.extrait).length
  const lectureAGarder = lecture?.actions.filter((a) => !match.actions.find((x) => x.id === a.id)?.extrait) ?? []

  return (
    <main className={`match vue-${onglet} ${lecture ? 'avec-lecture' : ''}`}>
      <header className="barre-match">
        <a href="#/" aria-label="Retour aux matchs"><Logo /></a>
        <h1>{match.equipe} – {match.adversaire}</h1>
        <div className="scores">
          {sets.map((s) => <span key={s.set}><small>Set {s.set}</small><b>{s.nous}–{s.eux}</b></span>)}
        </div>
        <nav>
          {([['saisie', 'Saisie'], ['stats', 'Mon équipe'], ['adversaire', 'Adversaire'], ['extraits', `Extraits${nbExtraits ? ` (${nbExtraits})` : ''}`]] as const).map(([o, libelle]) => (
            <button key={o} aria-pressed={onglet === o} onClick={() => setOnglet(o)}>{libelle}</button>
          ))}
        </nav>
        <span className={`etat ${etat}`} role="status">{ETATS[etat]}</span>
        <details className="menu">
          <summary>Match</summary>
          <div>
            <button onClick={() => setEdition(true)}>Modifier l’effectif et le format</button>
            <button onClick={() => choisir()}>Ajouter des vidéos</button>
            {liste.length > 0 && <button onClick={() => setDialogue('videos')}>Gérer les vidéos</button>}
            <button onClick={() => window.print()}>Imprimer ou enregistrer en PDF</button>
            <button onClick={() => telecharger(new Blob([JSON.stringify(match)], { type: 'application/json' }), `volleysis_${match.date}_${match.adversaire}.json`)}>Exporter les données du match</button>
            <Confirmer texte="Supprimer le match" confirmation={ESSAI ? 'Confirmer la suppression' : 'Supprimer le match et ses partages'} faire={supprimer} />
          </div>
        </details>
      </header>
      {etat === 'conflit' && (
        <p className="alerte" role="alert">
          Ce match a été modifié dans un autre onglet ou appareil. Tes derniers changements ici ne sont pas enregistrés. <button onClick={() => location.reload()}>Recharger la dernière version</button>
        </p>
      )}
      <div className="plan">
        <section className="colonne-video">
          <OngletsVideos videos={liste} courante={iv} ouvertes={new Set(Object.keys(fichiers))} choisir={(i) => { setLecture(null); attente.current = null; montrer(i) }} ajouter={() => choisir()} regler={() => setDialogue('videos')} />
          {url ? (
            <video ref={video} src={url} controls playsInline preload="auto" onTimeUpdate={suivre} onSeeked={() => rafraichir((n) => n + 1)}
              onLoadedMetadata={chargee}
              onError={() => setAlerteVideo('Ce navigateur ne sait pas lire cette vidéo. Essaie avec Chrome, ou convertis-la en MP4 (H.264).')} />
          ) : (
            <div className="sans-video" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
              e.preventDefault()
              recevoir([...e.dataTransfer.files].map((fichier) => ({ fichier })), courante)
            }}>
              <p>{courante ? `Set ${courante.set} : ${courante.nom}` : 'Ouvre la vidéo du match, ou une vidéo par set.'}</p>
              <div className="actions">
                {aRouvrir.length > 0 && <button className="principal" onClick={rouvrir}>{aRouvrir.length > 1 ? `Rouvrir les ${aRouvrir.length} vidéos` : `Rouvrir ${aRouvrir[0].nom}`}</button>}
                <button className={aRouvrir.length ? '' : 'principal'} onClick={() => choisir(courante)}>{courante ? 'Choisir le fichier' : 'Choisir les vidéos'}</button>
              </div>
              <p className="secondaire">{courante ? '' : 'Tu peux en sélectionner plusieurs à la fois. '}Elles restent sur ton ordinateur.</p>
            </div>
          )}
          <input ref={choix} type="file" multiple accept="video/*,.mkv,.mov" hidden onChange={(e) => {
            const l = [...(e.target.files ?? [])].map((fichier) => ({ fichier }))
            e.target.value = ''
            recevoir(l, cibleChoix.current)
          }} />
          {alerteVideo && <p className="alerte" role="alert">{alerteVideo}</p>}
          {lecture && (
            <div className="enchainement">
              <Commandes titre={lecture.titre} i={lecture.i} total={lecture.actions.length} aller={aller} />
              <div className="commandes">
                {lectureAGarder.length > 0
                  ? <button onClick={() => garder(lecture.actions)}>Ajouter aux extraits</button>
                  : <span className="secondaire">Dans les extraits</span>}
                <button className="discret" onClick={() => setLecture(null)}>Fermer</button>
              </div>
            </div>
          )}
          {onglet === 'saisie' && <Saisie match={match} video={video} active={!!url && !edition && !dialogue} videoId={courante?.id ?? ''} emplacementTerrain={emplacementTerrain} setPrevu={setIci} presentes={surLeTerrain(match, setIci, ici)} composer={() => setDialogue('composition')} noter={noter} annuler={annuler} commencer={() => setLecture(null)} />}
        </section>
        <section className="colonne-donnees">
          {onglet === 'saisie' && <div ref={setEmplacementTerrain} />}
          {onglet === 'saisie' && <ListeActions match={match} video={video} iv={iv} modifier={modifier} aller={(a) => { setLecture(null); placer(a) }} derniere={derniere} />}
          {onglet === 'stats' && <Statistiques joueurs={match.joueurs} actions={match.actions} sets={sets} camp="nous" jouer={jouer} />}
          {onglet === 'adversaire' && <AnalyseAdverse joueurs={match.joueursAdverses} actions={match.actions} sets={sets} jouer={jouer} />}
          {onglet === 'extraits' && <Extraits match={match} fichierDe={(a) => fichiers[match.videos[a.video ?? 0]?.id]} modifier={modifier} sauver={sauver} jouer={jouer} />}
        </section>
      </div>
      {dialogue === 'videos' && <ReglerVideos match={match} modifier={modifier} fermer={() => setDialogue(null)} />}
      {dialogue === 'composition' && <Composition match={match} set={setIci} depart={compositionDe(match, setIci)} fermer={() => setDialogue(null)} valider={(l) => {
        modifier((m) => ({ ...m, compositions: { ...m.compositions, [setIci]: l } }))
        setDialogue(null)
      }} />}
      {edition && <FormMatch titre="Modifier le match" match={match} fermer={() => setEdition(false)} valider={(m) => {
        modifier((x) => ({ ...x, equipe: m.equipe, adversaire: m.adversaire, date: m.date, joueurs: m.joueurs, compositions: m.compositions, joueursAdverses: m.joueursAdverses, reglages: m.reglages }))
        setEdition(false)
      }} />}
    </main>
  )
}
