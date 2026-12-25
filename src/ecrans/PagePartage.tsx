import { useEffect, useRef, useState } from 'react'
import { CodeSource } from '../composants/CodeSource.tsx'
import { AnalyseAdverse } from '../composants/AnalyseAdverse.tsx'
import { Logo } from '../composants/Logo.tsx'
import { Statistiques } from '../composants/Statistiques.tsx'
import { dateLongue, legende } from '../lib/format.ts'
import { chrono, setsGagnes, type Action, type AnalysePartagee } from '../lib/modele.ts'
import { partages } from '../lib/stockage.ts'

export function PagePartage({ id }: { id: string }) {
  const [analyse, setAnalyse] = useState<AnalysePartagee | null>(null)
  const [erreur, setErreur] = useState('')
  const [lecture, setLecture] = useState<{ titre: string; actions: Action[]; i: number } | null>(null)
  const [videoAbsente, setVideoAbsente] = useState(false)
  const [adverse, setAdverse] = useState(false)
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    partages.ouvrir(id).then((a) => {
      setAnalyse(a)
      setAdverse(!a.avecEquipe)
      document.title = `${a.equipe} – ${a.adversaire}`
      const extraits = chrono(a.actions).filter((x) => a.extraits.includes(x.id))
      if (extraits.length) setLecture({ titre: 'Tous les extraits', actions: extraits, i: 0 })
    }, (e: Error) => setErreur(e.message))
  }, [id])

  if (erreur) return <p className="centre alerte">{erreur}</p>
  if (!analyse) return null
  const dispo = new Set(analyse.extraits)
  const { sets } = analyse
  const Vue = adverse ? AnalyseAdverse : Statistiques
  const courante = lecture?.actions[lecture.i]
  const aller = (i: number) => {
    if (!lecture || !lecture.actions[i]) return
    setVideoAbsente(false)
    setLecture({ ...lecture, i })
    // La vidéo est remplacée au rendu suivant ; la lecture suit le geste de la personne.
    requestAnimationFrame(() => video.current?.play().catch(() => {}))
  }
  const jouer = (actions: Action[], titre: string) => {
    setVideoAbsente(false)
    setLecture({ actions: chrono(actions), titre, i: 0 })
    requestAnimationFrame(() => {
      video.current?.play().catch(() => {})
      video.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    })
  }

  return (
    <main className="partage">
      <Logo />
      <header className="entete">
        <div>
          <h1>{analyse.equipe} – {analyse.adversaire}</h1>
          <p className="secondaire">{dateLongue(analyse.date)}</p>
        </div>
        <b className="tableau">{setsGagnes(sets)}</b>
      </header>
      <div className={lecture ? 'duo' : ''}>
        {lecture && courante && (
          <section className="colonne-video">
            <video ref={video} src={partages.urlExtrait(id, courante.id)} controls playsInline preload="metadata"
              onEnded={() => aller(lecture.i + 1)} onError={() => setVideoAbsente(true)} />
            {videoAbsente && <p className="alerte">Cet extrait n’est pas disponible.</p>}
            <Commandes titre={lecture.titre} i={lecture.i} total={lecture.actions.length} aller={aller} />
            <ol className="passages">
              {lecture.actions.map((a, i) => (
                <li key={a.id}>
                  <button aria-current={i === lecture.i} onClick={() => aller(i)}>
                    <span>Set {a.set}</span>
                    <span>{legende(a, analyse)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section>
          {analyse.avecEquipe && analyse.avecAdversaire && (
            <div className="onglets principaux" role="group" aria-label="Choisir l’équipe">
              <button aria-pressed={!adverse} onClick={() => setAdverse(false)}>{analyse.equipe}</button>
              <button aria-pressed={adverse} onClick={() => setAdverse(true)}>{analyse.adversaire}</button>
            </div>
          )}
          <Vue camp="nous" joueurs={adverse ? analyse.joueursAdverses : analyse.joueurs} actions={analyse.actions} sets={sets}
            jouer={dispo.size ? jouer : undefined} lisible={(a) => dispo.has(a.id)} />
          {dispo.size > 0 && <p className="secondaire">Les chiffres soulignés ouvrent les extraits correspondants. Seuls les extraits choisis sont disponibles.</p>}
        </section>
      </div>
      <CodeSource />
    </main>
  )
}

export function Commandes({ titre, i, total, aller }: { titre: string; i: number; total: number; aller: (i: number) => void }) {
  return (
    <div className="commandes">
      <strong>{titre}</strong>
      <span className="secondaire">{i + 1} sur {total}</span>
      <button disabled={i === 0} onClick={() => aller(i - 1)}>Précédent</button>
      <button disabled={i >= total - 1} onClick={() => aller(i + 1)}>Suivant</button>
    </div>
  )
}
