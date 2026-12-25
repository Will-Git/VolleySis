import { useEffect, useRef, useState } from 'react'
import { decouper } from '../lib/decoupe.ts'
import { decrire, legende, nomFichier, octets, pluriel, temps } from '../lib/format.ts'
import { chrono, passage, type Action, type Match } from '../lib/modele.ts'
import { ESSAI } from '../lib/stockage.ts'
import { telecharger } from '../lib/telecharger.ts'
import { Partager } from './Partager.tsx'
import type { Jouer } from './Statistiques.tsx'

export function Extraits({ match, fichierDe, modifier, sauver, jouer }: {
  match: Match
  /** Vidéo ouverte sur laquelle une action a été notée. */
  fichierDe: (a: Action) => File | undefined
  modifier: (f: (m: Match) => Match) => void
  sauver: () => Promise<void>
  jouer: Jouer
}) {
  const [travail, setTravail] = useState<{ texte: string; fraction: number } | null>(null)
  const [erreur, setErreur] = useState('')
  const [fait, setFait] = useState('')
  const arret = useRef<AbortController>(null)
  const extraits = chrono(match.actions.filter((a) => a.extrait))
  const manquantes = [...new Set(extraits.filter((a) => !fichierDe(a)).map((a) => a.video ?? 0))]
  const pret = !manquantes.length
  const duree = (cle: 'avant' | 'apres', libelle: string) => (
    <label>{libelle} <select value={match.reglages[cle]} onChange={(e) => modifier((m) => ({ ...m, reglages: { ...m.reglages, [cle]: Number(e.target.value) } }))}>
      {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, match.reglages[cle]])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} s</option>)}
    </select></label>
  )
  useEffect(() => () => arret.current?.abort(), [])

  /** Lance un travail long, annulable, avec une progression. */
  const lancer = async (f: (signal: AbortSignal, avancer: (texte: string, fraction: number) => void) => Promise<string>) => {
    const c = (arret.current = new AbortController())
    setErreur('')
    setFait('')
    setTravail({ texte: 'Préparation', fraction: 0 })
    try {
      setFait(await f(c.signal, (texte, fraction) => setTravail({ texte, fraction })))
    } catch (e) {
      if (!c.signal.aborted) setErreur((e as Error).message || 'La découpe a échoué.')
    } finally {
      setTravail(null)
    }
  }
  const decrirePassage = (a: Action) => {
    const fichier = fichierDe(a)
    if (!fichier) throw new Error(`Ouvre ${nomVideo(a)} pour découper ses extraits.`)
    return { fichier, ...passage(a, match.reglages) }
  }
  const nomVideo = (a: Action) => match.videos.length > 1 ? `la vidéo du set ${match.videos[a.video ?? 0]?.set ?? a.set}` : 'la vidéo du match'
  const decouperUn = (a: Action, signal: AbortSignal, progression: (x: number) => void) =>
    decouper([decrirePassage(a)], { signal, progression })

  const montage = () => lancer(async (signal, avancer) => {
    const b = await decouper(extraits.map(decrirePassage), {
      signal,
      progression: (x) => avancer('Montage des extraits', x),
    })
    telecharger(b, `${match.date}_${match.equipe}_${match.adversaire}_extraits.mp4`)
    return `Montage prêt (${octets(b.size)}).`
  })
  const separes = () => lancer(async (signal, avancer) => {
    for (const [i, a] of extraits.entries()) {
      const b = await decouperUn(a, signal, (x) => avancer(`Extrait ${i + 1} sur ${extraits.length}`, (i + x) / extraits.length))
      telecharger(b, `${nomFichier(a, match)}.mp4`)
    }
    return `${pluriel(extraits.length, 'extrait')} dans tes téléchargements.`
  })
  const basculer = (id: string) =>
    modifier((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, extrait: false } : a)) }))

  return (
    <div className="extraits">
      <div className="tete-saisie"><h2>Extraits choisis</h2><div className="durees">{duree('avant', 'Avant l’action')}{duree('apres', 'Après')}</div></div>
      {extraits.length === 0 ? (
        <p className="vide">Aucun extrait pour l’instant. Marque une action avec ☆ dans la saisie, ou clique sur un chiffre des statistiques puis sur « Ajouter aux extraits ».</p>
      ) : (
        <>
          <ol className="liste">
            {extraits.map((a) => (
              <li key={a.id}><div className="ligne">
                <button className="voir" onClick={() => jouer([a], legende(a, match))}>
                  <span className="t">{temps(a.t)}</span>
                  <span className="quoi">{legende(a, match)}</span>
                  <span className="score"><small>Set {a.set}</small></span>
                </button>
                <button className="discret" aria-label={`Retirer ${decrire(a)} à ${temps(a.t)}`} onClick={() => basculer(a.id)}>Retirer</button>
              </div></li>
            ))}
          </ol>
          <div className="actions">
            <button disabled={!pret || !!travail} onClick={montage}>Télécharger en un seul montage</button>
            <button disabled={!pret || !!travail} onClick={separes}>Télécharger un fichier par action</button>
          </div>
          {!pret && <p className="secondaire">Ouvre {match.videos.length > 1 ? `les vidéos des sets ${manquantes.map((i) => match.videos[i]?.set).join(', ')}` : 'la vidéo du match'} pour découper les extraits.</p>}
        </>
      )}
      {!ESSAI && <Partager match={match} choisis={extraits} fichierDe={fichierDe} occupe={!!travail} sauver={sauver} lancer={lancer} decouperUn={decouperUn} />}
      {travail && (
        <div className="travail" role="status">
          <span>{travail.texte}, {Math.round(travail.fraction * 100)} %</span>
          <progress value={travail.fraction} />
          <button onClick={() => arret.current?.abort()}>Annuler</button>
        </div>
      )}
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
      {fait && <p role="status">{fait}</p>}
    </div>
  )
}
