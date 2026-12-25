import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AnalyseLue } from '../composants/AnalyseLue.tsx'
import { Logo } from '../composants/Logo.tsx'
import { dateLongue } from '../lib/format.ts'
import type { AnalysePartagee, EquipePartagee } from '../lib/modele.ts'
import { ErreurApi, liens } from '../lib/stockage.ts'

/** Lien des joueuses : tous les matchs publiés de leur équipe. */
export function PageEquipe({ id }: { id: string }) {
  const [equipe, setEquipe] = useState<EquipePartagee | null>(null)
  const [matchId, setMatchId] = useState('')
  const [ouvert, setOuvert] = useState<{ id: string; analyse: AnalysePartagee } | null>(null)
  const [codeDemande, setCodeDemande] = useState(false)
  const [erreur, setErreur] = useState('')

  const charger = useCallback(() => liens.ouvrir(id).then((e) => {
    setCodeDemande(false)
    setEquipe(e)
    setMatchId(e.matchs[0]?.id ?? '')
    document.title = e.equipe
  }, (e: Error) => (e instanceof ErreurApi && e.statut === 401 ? setCodeDemande(true) : setErreur(e.message))), [id])
  useEffect(() => void charger(), [charger])
  useEffect(() => {
    if (!matchId) return
    let actuel = true
    liens.match(id, matchId).then(
      (analyse) => actuel && setOuvert({ id: matchId, analyse }),
      (e: Error) => actuel && setErreur(e.message),
    )
    return () => void (actuel = false)
  }, [id, matchId])

  if (erreur) return <p className="centre alerte">{erreur}</p>
  if (codeDemande) return <DemanderCode id={id} reussi={charger} />
  if (!equipe) return null
  if (!equipe.matchs.length) return <main className="connexion"><Logo /><p>Aucun match de {equipe.equipe} n’est publié pour l’instant.</p></main>
  if (!ouvert) return null
  return (
    <AnalyseLue analyse={ouvert.analyse} lien={id} urlExtrait={(a) => liens.urlExtrait(id, ouvert.id, a)}
      titre={equipe.equipe}
      sousTitre={
        <select aria-label="Match" value={matchId} onChange={(e) => setMatchId(e.target.value)}>
          {equipe.matchs.map((m) => <option key={m.id} value={m.id}>{m.adversaire}, {dateLongue(m.date)}</option>)}
        </select>
      } />
  )
}

function DemanderCode({ id, reussi }: { id: string; reussi: () => void }) {
  const [code, setCode] = useState('')
  const [erreur, setErreur] = useState('')
  const envoyer = (e: FormEvent) => {
    e.preventDefault()
    setErreur('')
    liens.donnerCode(id, code).then(reussi, (x: Error) => setErreur(x.message))
  }
  return (
    <main className="connexion">
      <Logo />
      <form onSubmit={envoyer}>
        <label>Code de l’équipe<input required autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <button className="principal">Ouvrir</button>
        {erreur && <p className="alerte" role="alert">{erreur}</p>}
      </form>
    </main>
  )
}
