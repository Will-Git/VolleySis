import { useEffect, useRef, useState, type ReactNode } from 'react'
import { decrire, legende, nomJoueur } from '../lib/format.ts'
import { chrono, setsGagnes, type Action, type AnalysePartagee } from '../lib/modele.ts'
import { AnalyseAdverse } from './AnalyseAdverse.tsx'
import { CodeSource } from './CodeSource.tsx'
import { Commandes } from './Commandes.tsx'
import { FicheJoueuse } from './FicheJoueuse.tsx'
import { Logo } from './Logo.tsx'
import { Statistiques } from './Statistiques.tsx'

type Lecture = { titre: string; actions: Action[]; i: number }

const memoire = {
  lire: (cle: string) => {
    try { return localStorage.getItem(cle) } catch { return null }
  },
  ecrire: (cle: string, x: string) => {
    try { localStorage.setItem(cle, x) } catch { /* Navigation privée : le choix n'est pas retenu. */ }
  },
}

/** Un match partagé : les statistiques de l'équipe, ou celles d'une joueuse avec ses extraits. */
export function AnalyseLue({ analyse, lien, urlExtrait, titre, sousTitre }: {
  analyse: AnalysePartagee
  /** Identifiant du lien, pour retenir la joueuse choisie sur cet appareil. */
  lien: string
  urlExtrait: (actionId: string) => string
  titre: ReactNode
  sousTitre: ReactNode
}) {
  const cle = `volleysis-selection-${lien}`
  // La joueuse est retenue par numéro et nom : son identifiant peut changer d'un match à l'autre.
  const [choix, setChoix] = useState(() => memoire.lire(cle) ?? '')
  const [volet, setVolet] = useState<'stats' | 'extraits'>('stats')
  const [lecture, setLecture] = useState<Lecture | null>(null)
  const [videoAbsente, setVideoAbsente] = useState(false)
  const video = useRef<HTMLVideoElement>(null)

  const { sets } = analyse
  const dispo = new Set(analyse.extraits)
  const presentes = analyse.joueurs.filter((j) => analyse.actions.some((a) => a.camp === 'nous' && a.joueurId === j.id))
  const adverse = !analyse.avecEquipe || (analyse.avecAdversaire && choix === 'adversaire')
  const joueuse = adverse ? undefined : presentes.find((j) => nomJoueur(j) === choix)

  useEffect(() => {
    // La vue de l'équipe reste sans vidéo ; une joueuse retrouve les siennes.
    const extraits = adverse || joueuse
      ? chrono(analyse.actions).filter((a) => dispo.has(a.id) && (adverse ? a.camp === 'eux' : a.camp === 'nous' && a.joueurId === joueuse!.id))
      : []
    setVideoAbsente(false)
    setLecture(extraits.length ? { titre: adverse ? 'Tous les extraits' : 'Tes extraits', actions: extraits, i: 0 } : null)
  }, [analyse, adverse, joueuse?.id])

  const courante = lecture?.actions[lecture.i]
  const lire = (l: Lecture) => {
    if (!l.actions[l.i]) return
    setVideoAbsente(false)
    setLecture(l)
    // La vidéo est remplacée au rendu suivant ; la lecture suit le geste de la personne.
    requestAnimationFrame(() => video.current?.play().catch(() => {}))
  }
  const aller = (i: number) => lecture && lire({ ...lecture, i })
  const jouer = (actions: Action[], titre: string) => {
    setVolet('extraits')
    lire({ actions: chrono(actions), titre, i: 0 })
  }
  const choisir = (x: string) => {
    setChoix(x)
    setVolet('stats')
    memoire.ecrire(cle, x)
  }

  return (
    <main className="partage">
      <header className="entete">
        <Logo />
        <div className="titre">
          <h1>{titre}</h1>
          <p className="secondaire">{sousTitre}</p>
        </div>
        <b className="tableau">{setsGagnes(sets)}</b>
      </header>
      <div className="choix">
        {analyse.avecEquipe && (
          <label>Sélection{' '}
            <select value={adverse ? 'adversaire' : joueuse ? choix : ''} onChange={(e) => choisir(e.target.value)}>
              <option value="">Toute l’équipe</option>
              {presentes.map((j) => <option key={j.id}>{nomJoueur(j)}</option>)}
              {analyse.avecAdversaire && <option value="adversaire">Adversaire : {analyse.adversaire}</option>}
            </select>
          </label>
        )}
        {lecture && (
          <div className="onglets volets" role="group" aria-label="Choisir la vue">
            <button aria-pressed={volet === 'stats'} onClick={() => setVolet('stats')}>Stats</button>
            <button aria-pressed={volet === 'extraits'} onClick={() => setVolet('extraits')}>Extraits ({lecture.actions.length})</button>
          </div>
        )}
        {!lecture && !joueuse && !adverse && dispo.size > 0 && <span className="secondaire">Choisis ton nom pour voir tes extraits.</span>}
        {!lecture && joueuse && <span className="secondaire">Pas d’extrait pour ce match.</span>}
      </div>
      <div className={lecture ? `duo volet-${volet}` : ''}>
        {lecture && courante && (
          <section className="colonne-video">
            <video ref={video} src={urlExtrait(courante.id)} controls playsInline preload="metadata"
              onEnded={() => aller(lecture.i + 1)} onError={() => setVideoAbsente(true)} />
            {videoAbsente && <p className="alerte">Cet extrait n’est pas disponible.</p>}
            <Commandes titre={lecture.titre} i={lecture.i} total={lecture.actions.length} aller={aller} />
            <ol className="passages">
              {lecture.actions.map((a, i) => (
                <li key={a.id}>
                  <button aria-current={i === lecture.i} onClick={() => aller(i)}>
                    <span>Set {a.set}</span>
                    <span>{joueuse ? decrire(a) : legende(a, analyse)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section className="lecture-stats">
          {adverse
            ? <AnalyseAdverse joueurs={analyse.joueursAdverses} actions={analyse.actions} sets={sets} jouer={dispo.size ? jouer : undefined} lisible={(a) => dispo.has(a.id)} />
            : joueuse
              ? <FicheJoueuse key={joueuse.id} joueur={joueuse} actions={analyse.actions} sets={sets} />
              : <Statistiques camp="nous" joueurs={analyse.joueurs} actions={analyse.actions} sets={sets} />}
        </section>
      </div>
      <CodeSource />
    </main>
  )
}
