import { useEffect, useState } from 'react'
import { AnalyseLue } from '../composants/AnalyseLue.tsx'
import { dateLongue } from '../lib/format.ts'
import type { AnalysePartagee } from '../lib/modele.ts'
import { partages } from '../lib/stockage.ts'

/** Lien vers un seul match. */
export function PagePartage({ id }: { id: string }) {
  const [analyse, setAnalyse] = useState<AnalysePartagee | null>(null)
  const [erreur, setErreur] = useState('')

  useEffect(() => {
    partages.ouvrir(id).then((a) => {
      setAnalyse(a)
      document.title = `${a.equipe} – ${a.adversaire}`
    }, (e: Error) => setErreur(e.message))
  }, [id])

  if (erreur) return <p className="centre alerte">{erreur}</p>
  if (!analyse) return null
  return <AnalyseLue analyse={analyse} lien={id} urlExtrait={(a) => partages.urlExtrait(id, a)}
    titre={`${analyse.equipe} – ${analyse.adversaire}`} sousTitre={dateLongue(analyse.date)} />
}
