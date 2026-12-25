import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnalyseAdverse } from '../composants/AnalyseAdverse.tsx'
import { Confirmer } from '../composants/Confirmer.tsx'
import { Extraits } from '../composants/Extraits.tsx'
import { FormMatch } from '../composants/FormMatch.tsx'
import { Logo } from '../composants/Logo.tsx'
import { ListeActions } from '../composants/ListeActions.tsx'
import { Saisie } from '../composants/Saisie.tsx'
import { Statistiques } from '../composants/Statistiques.tsx'
import { octets } from '../lib/format.ts'
import { chrono, passage, scores, setPour, type Action, type Camp, type Joueur } from '../lib/modele.ts'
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
  const [fichier, setFichier] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [alerteVideo, setAlerteVideo] = useState('')
  const [connue, setConnue] = useState<FileSystemFileHandle>()
  const [lecture, setLecture] = useState<{ titre: string; actions: Action[]; i: number } | null>(null)
  const [derniere, setDerniere] = useState<string | null>(null)
  const [emplacementTerrain, setEmplacementTerrain] = useState<HTMLElement | null>(null)
  const video = useRef<HTMLVideoElement>(null)
  const choix = useRef<HTMLInputElement>(null)

  useEffect(() => void videos.retrouver(id).then(setConnue), [id])
  useEffect(() => {
    if (!fichier) return
    const u = URL.createObjectURL(fichier)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [fichier])
  useEffect(() => {
    if (match) document.title = `${match.equipe} – ${match.adversaire}`
  }, [match?.equipe, match?.adversaire])

  const ouvrir = (f: File) => {
    const attendu = match?.video
    setAlerteVideo(
      attendu && attendu.taille !== f.size && match.actions.length
        ? `Ce fichier n’est pas celui utilisé pour la saisie (${attendu.nom}, ${octets(attendu.taille)}). Les moments notés peuvent être décalés.`
        : '',
    )
    setFichier(f)
    if (!attendu || !match.actions.length) modifier((m) => ({ ...m, video: { nom: f.name, taille: f.size } }))
  }
  const choisir = async () => {
    const selecteur = (window as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker
    if (!selecteur) return choix.current!.click()
    try {
      const [h] = await selecteur({ types: [{ description: 'Vidéo', accept: { 'video/*': ['.mp4', '.mov', '.m4v', '.mkv', '.webm'] } }] })
      ouvrir(await h.getFile())
      setConnue(h)
      void videos.memoriser(id, h)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') choix.current!.click()
    }
  }
  const rouvrir = async () => {
    try {
      const h = connue as FileSystemFileHandle & { requestPermission(o: object): Promise<PermissionState> }
      if ((await h.requestPermission({ mode: 'read' })) !== 'granted') return
      ouvrir(await h.getFile())
    } catch {
      setConnue(undefined)
      setAlerteVideo('Cette vidéo a été déplacée ou supprimée. Choisis-la à nouveau.')
    }
  }

  const reglages = match?.reglages
  const placer = useCallback((a: Action) => {
    const v = video.current
    if (!v || !reglages) return
    v.currentTime = passage(a, reglages).debut
    v.play().catch(() => {})
  }, [reglages])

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
    if (!v || !a || v.seeking || !match) return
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
      const commun = { id: nouvelle, t: Math.round(t * 100) / 100, set: set ?? setPour(t, m.actions, m.reglages) }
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
  }, [modifier])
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
            {fichier && <button onClick={choisir}>Changer de vidéo</button>}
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
          {url ? (
            <video ref={video} src={url} controls playsInline preload="auto" onTimeUpdate={suivre}
              onLoadedMetadata={() => { const a = lecture?.actions[lecture.i]; if (a) placer(a) }}
              onError={() => setAlerteVideo('Ce navigateur ne sait pas lire cette vidéo. Essaie avec Chrome, ou convertis-la en MP4 (H.264).')} />
          ) : (
            <div className="sans-video" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
              e.preventDefault()
              const f = e.dataTransfer.files[0]
              if (f) ouvrir(f)
            }}>
              <p>{match.video ? `Vidéo du match : ${match.video.nom}` : 'Ouvre la vidéo du match pour noter les actions.'}</p>
              <div className="actions">
                {connue && <button className="principal" onClick={rouvrir}>Rouvrir {connue.name}</button>}
                <button className={connue ? '' : 'principal'} onClick={choisir}>Choisir une vidéo</button>
              </div>
              <p className="secondaire">Elle reste sur ton ordinateur et n’est jamais envoyée en entier.</p>
            </div>
          )}
          <input ref={choix} type="file" accept="video/*,.mkv,.mov" hidden onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) ouvrir(f)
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
          {onglet === 'saisie' && <Saisie match={match} video={video} active={!!url && !edition} emplacementTerrain={emplacementTerrain} setPrevu={(t) => setPour(t, match.actions, match.reglages)} noter={noter} annuler={annuler} commencer={() => setLecture(null)} />}
        </section>
        <section className="colonne-donnees">
          {onglet === 'saisie' && <div ref={setEmplacementTerrain} />}
          {onglet === 'saisie' && <ListeActions match={match} video={video} modifier={modifier} aller={(a) => { setLecture(null); placer(a) }} derniere={derniere} />}
          {onglet === 'stats' && <Statistiques joueurs={match.joueurs} actions={match.actions} sets={sets} camp="nous" jouer={jouer} />}
          {onglet === 'adversaire' && <AnalyseAdverse joueurs={match.joueursAdverses} actions={match.actions} sets={sets} jouer={jouer} />}
          {onglet === 'extraits' && <Extraits match={match} fichier={fichier} modifier={modifier} sauver={sauver} jouer={jouer} />}
        </section>
      </div>
      {edition && <FormMatch titre="Modifier le match" match={match} fermer={() => setEdition(false)} valider={(m) => {
        modifier((x) => ({ ...x, equipe: m.equipe, adversaire: m.adversaire, date: m.date, joueurs: m.joueurs, joueursAdverses: m.joueursAdverses, reglages: m.reglages }))
        setEdition(false)
      }} />}
    </main>
  )
}
