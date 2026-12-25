import { useCallback, useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { decrire, nomJoueur, temps } from '../lib/format.ts'
import { EVENEMENTS, GESTES, MANIERES, avecTrajectoire, type Camp, type Joueur, type Match } from '../lib/modele.ts'
import { BROUILLON_VIDE, choisirGeste, commencerChangement, conclure, faireEntrer, frapper, pointer, type ActionSaisie, type Brouillon, type Effet } from '../lib/saisie.ts'
import { destination, zoneDe } from '../lib/terrain.ts'
import { Pastille } from './Pastille.tsx'
import { Fleche, Terrain, useRotation } from './Terrain.tsx'

const garderFocus = (e: MouseEvent) => e.preventDefault()

export function Saisie({ match, video, active, videoId, emplacementTerrain, setPrevu, presentes, composer, noter, annuler, commencer }: {
  match: Match
  video: RefObject<HTMLVideoElement | null>
  active: boolean
  /** Changer de vidéo abandonne la saisie en cours. */
  videoId: string
  /** Où afficher le terrain : à côté de la vidéo, pour garder les deux sous les yeux. */
  emplacementTerrain: HTMLElement | null
  /** Set où sera rangée une action notée à ce moment de la vidéo. */
  setPrevu: number
  /** Joueuses sur le terrain, si la composition est connue. */
  presentes: Set<string> | null
  composer: () => void
  noter: (a: ActionSaisie, t: number, camp: Camp, set: number | null) => void
  annuler: () => void
  /** Appelé quand une saisie commence. */
  commencer: () => void
}) {
  const [camp, setCamp] = useState<Camp>('nous')
  const [brouillon, setBrouillon] = useState<Brouillon>(BROUILLON_VIDE)
  const [setChoisi, setSetChoisi] = useState<number | null>(null)
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null)
  const [pause, setPause] = useState(() => localStorage.getItem('volleysis.pause') !== 'non')
  const [vitesse, setVitesse] = useState(1)
  const { rotation, tourner } = useRotation()
  const reprendre = useRef(false)
  const joueurs = camp === 'nous' ? match.joueurs : match.joueursAdverses
  useEffect(() => {
    setBrouillon(BROUILLON_VIDE)
    reprendre.current = false
  }, [videoId])
  const t = () => video.current?.currentTime ?? 0

  const appliquer = useCallback((e: Effet | null) => {
    const v = video.current
    if (!e || !v) return
    if (e.genre === 'erreur') return setMessage({ texte: e.message, erreur: true })
    commencer()
    if (e.genre === 'action') {
      noter(e.action, e.t, camp, setChoisi)
      setSetChoisi(null)
      const a = e.action
      if (a.type === 'changement') {
        setMessage({ texte: `Noté à ${temps(e.t)} : la ${a.entre} entre pour la ${a.sort}`, erreur: false })
      } else {
        const numero = 'numero' in a ? `${camp === 'eux' ? 'Adv. ' : ''}${a.numero ?? '?'}, ` : ''
        setMessage({ texte: `Noté à ${temps(e.t)} : ${numero}${decrire({ id: '', t: 0, set: 1, camp, joueurId: null, resultat: null, ...a }).toLowerCase()}`, erreur: false })
      }
    } else setMessage(null)
    const suivant = e.genre === 'brouillon' ? e.brouillon : BROUILLON_VIDE
    if (suivant.t !== null && pause && !v.paused) {
      reprendre.current = true
      v.pause()
    }
    if (suivant.t === null && reprendre.current) {
      reprendre.current = false
      v.play().catch(() => {})
    }
    setBrouillon(suivant)
  }, [video, commencer, noter, pause, camp, setChoisi])

  const changerCamp = useCallback((c: Camp) => {
    setCamp(c)
    appliquer({ genre: 'brouillon', brouillon: BROUILLON_VIDE })
  }, [appliquer])

  useEffect(() => {
    if (!active) return
    const touche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement
      if (cible.closest('input, select, textarea, dialog')) return
      const v = video.current
      if (!v) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return annuler()
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const prendre = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === ' ') {
        if (cible.closest('button, summary, a')) return
        prendre()
        return void (v.paused ? v.play().catch(() => {}) : v.pause())
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        prendre()
        v.currentTime += (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 3)
        return
      }
      if (e.key.toLowerCase() === 'e') {
        prendre()
        return changerCamp(camp === 'nous' ? 'eux' : 'nous')
      }
      const effet = frapper(brouillon, { key: e.key, code: e.code }, v.currentTime, joueurs, camp)
      if (!effet) return
      e.preventDefault()
      appliquer(effet)
    }
    addEventListener('keydown', touche, true)
    return () => removeEventListener('keydown', touche, true)
  }, [active, brouillon, joueurs, camp, appliquer, annuler, changerCamp, video])

  const geste = GESTES.find((g) => g.id === brouillon.geste)
  const joueur = joueurs.find((j) => String(j.numero) === brouillon.numero)
  const trajectoire = camp === 'eux' && !!geste && avecTrajectoire(geste.id)
  const distribution = camp === 'nous' && geste?.id === 'passe'
  const surBanc = (j: Joueur) => camp === 'nous' && !!presentes && !presentes.has(j.id)
  const changer = (b: Brouillon) => appliquer({ genre: 'brouillon', brouillon: b })

  const changement = brouillon.entrante !== undefined
  const consigne = changement ? 'Numéro de la joueuse qui entre, puis Entrée si besoin.'
    : trajectoire
    ? !brouillon.de ? 'Clique sur le terrain : d’où part le ballon ?' : !brouillon.vers ? 'Et où arrive-t-il ?' : 'Il reste le résultat.'
    : distribution ? 'Zone servie (facultatif), puis résultat.'
    : geste ? 'Choisis le résultat.'
    : brouillon.t !== null ? 'Choisis le geste.'
    : camp === 'nous' ? 'Numéro, geste, résultat. Exemple : 7 A 4 pour un point de la 7 en attaque.'
    : 'Numéro si tu le vois, geste, départ et arrivée sur le terrain, résultat. Ou clique directement sur le terrain : depuis la ligne de fond pour un service, plus près du filet pour une attaque.'

  return (
    <div className="saisie" onMouseDown={(e) => (e.target as HTMLElement).closest('button') && garderFocus(e)}>
      <fieldset disabled={!active}>
        <div className="tete-saisie">
          <div className="onglets" role="group" aria-label="Équipe à noter">
            <button aria-pressed={camp === 'nous'} onClick={() => changerCamp('nous')}>{match.equipe}</button>
            <button aria-pressed={camp === 'eux'} onClick={() => changerCamp('eux')}>{match.adversaire}</button>
          </div>
          <kbd>E</kbd>
          {camp === 'nous' && <button className="discret" onClick={composer}>Composition</button>}
          <label>Set <select value={setChoisi ?? ''} onChange={(e) => {
            setSetChoisi(e.target.value ? Number(e.target.value) : null)
            e.target.blur()
          }}>
            <option value="">automatique ({setPrevu})</option>
            {Array.from({ length: match.reglages.setsMax }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select></label>
        </div>
        <div className={`postes-saisie ${distribution ? 'avec-terrain' : ''}`}>
          <div className="paves">
            <ol className="piste" aria-hidden>
              <li className={brouillon.numero ? 'fait' : ''}>{brouillon.numero ? nomJoueur(joueur) || brouillon.numero : 'Joueuse'}</li>
              {changement
                ? <li className={brouillon.entrante ? 'fait' : ''}>{brouillon.entrante ? `${brouillon.entrante}…` : 'Qui entre ?'}</li>
                : <>
                  <li className={geste ? 'fait' : ''}>{geste?.libelle ?? 'Geste'}</li>
                  {trajectoire && <li className={brouillon.vers ? 'fait' : ''}>{brouillon.de ? `${zoneDe(brouillon.de)} → ${brouillon.vers ? destination(brouillon.vers) : '?'}` : 'Trajet'}</li>}
                  {distribution && <li className={brouillon.zone ? 'fait' : ''}>{brouillon.zone ? `Zone ${brouillon.zone}` : 'Zone'}</li>}
                  <li>Résultat</li>
                </>}
            </ol>
            <div className="maillots">
              {[...joueurs].sort((a, b) => Number(surBanc(a)) - Number(surBanc(b))).map((j) => (
                <button key={j.id} aria-pressed={joueur?.id === j.id} className={surBanc(j) ? 'banc' : ''} title={surBanc(j) ? 'Sur le banc' : undefined}
                  onClick={() => changement && j.id !== joueur?.id ? appliquer(faireEntrer(brouillon, j.numero, t())) : changer({ ...brouillon, entrante: undefined, numero: String(j.numero), t: brouillon.t ?? t() })}>
                  <b>{j.numero}</b>{j.nom && <span>{j.nom}</span>}
                </button>
              ))}
              {camp === 'eux' && brouillon.numero && !joueur && <button aria-pressed><b>{brouillon.numero}</b><span>nouvelle</span></button>}
              {camp === 'eux' && !joueurs.length && !brouillon.numero && <span className="secondaire">Tape un numéro : la joueuse s’ajoute toute seule.</span>}
            </div>
            <div className="pave gestes">
              {GESTES.map((g) => (
                <button key={g.id} aria-pressed={geste?.id === g.id} onClick={() => appliquer(choisirGeste(brouillon, g.id, t(), joueurs, camp))}>
                  {g.libelle} <kbd>{g.touche.toUpperCase()}</kbd>
                </button>
              ))}
            </div>
            {trajectoire && (
              <div className="pave manieres">
                {MANIERES[geste.id]!.map((m) => <button key={m} aria-pressed={brouillon.maniere === m} onClick={() => changer({ ...brouillon, maniere: brouillon.maniere === m ? undefined : m })}>{m}</button>)}
              </div>
            )}
            <div className={`pave ${geste ? 'resultats' : 'evenements'}`}>
              {geste ? geste.resultats.map((r, i) => (
                <button key={r.code} onClick={() => appliquer(conclure(brouillon, r.code, t()))}><Pastille code={r.code} /> {r.libelle} <kbd>{i + 1}</kbd></button>
              )) : <>{EVENEMENTS.map((ev) => (
                <button key={ev.id} onClick={() => appliquer({ genre: 'action', t: brouillon.t ?? t(), action: { type: ev.id } })}>{ev.libelle} <kbd>{ev.touche.toUpperCase()}</kbd></button>
              ))}
              {camp === 'nous' && <button aria-pressed={changement} title="Choisis d’abord la joueuse qui sort" onClick={() => appliquer(commencerChangement(brouillon, t(), joueurs))}>Changement <kbd>C</kbd></button>}</>}
            </div>
            <p className="consigne">{consigne}{brouillon.t !== null && <span className="secondaire"> À {temps(brouillon.t)}, Échap pour annuler.</span>}</p>
            <p className={`message ${message?.erreur ? 'alerte' : 'secondaire'}`} role="status">{message?.texte}</p>
          </div>
          {camp === 'eux' && active && emplacementTerrain && createPortal(
            <div className="terrain-saisie">
              <Terrain rotation={rotation} etiquette="Terrain : clique le départ puis l’arrivée" service pointer={(p) => changer(pointer(brouillon, p, t()))}>
                {brouillon.de && !brouillon.vers && <circle className="depart" cx={brouillon.de[0]} cy={brouillon.de[1]} r={0.35} />}
                {brouillon.de && brouillon.vers && <Fleche de={brouillon.de} vers={brouillon.vers} classe="gagnant" />}
              </Terrain>
              <button onClick={tourner}>Pivoter le terrain</button>
            </div>,
            emplacementTerrain,
          )}
          {distribution && (
            <div className="terrain-saisie demi">
              <Terrain etiquette="Zone servie" choisir={(z) => changer({ ...brouillon, zone: z })} zones={{ camp: 'nous', texte: String, active: brouillon.zone }} />
            </div>
          )}
        </div>
        <div className="options">
          <label><input type="checkbox" checked={pause} onChange={(e) => {
            setPause(e.target.checked)
            localStorage.setItem('volleysis.pause', e.target.checked ? 'oui' : 'non')
            e.target.blur()
          }} /> Mettre en pause pendant la saisie</label>
          <label>Vitesse <select value={vitesse} onChange={(e) => {
            const x = Number(e.target.value)
            setVitesse(x)
            if (video.current) video.current.playbackRate = video.current.defaultPlaybackRate = x
            e.target.blur()
          }}>{[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => <option key={x} value={x}>× {String(x).replace('.', ',')}</option>)}</select></label>
          <details className="menu haut">
            <summary>Raccourcis</summary>
            <dl>
              {([['Espace', 'Lecture ou pause'], ['← →', 'Reculer ou avancer de 3 s, 10 s avec Maj'], ['E', 'Changer d’équipe'], ['7 A 4', 'Numéro, geste, résultat'], ['7 C 12', 'La 12 entre pour la 7'], ['Échap', 'Abandonner la saisie'], ['Ctrl + Z', 'Annuler la dernière action']]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </details>
        </div>
      </fieldset>
    </div>
  )
}
