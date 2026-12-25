import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow-condensed/latin-600.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Accueil } from './ecrans/Accueil.tsx'
import { Connexion, Invitation } from './ecrans/Connexion.tsx'
import { PageMatch } from './ecrans/PageMatch.tsx'
import { PageEquipe } from './ecrans/PageEquipe.tsx'
import { PagePartage } from './ecrans/PagePartage.tsx'
import { session, type EtatSession } from './lib/stockage.ts'
import './style.css'

const lireRoute = () => location.hash.replace(/^#\/?/, '').split('/')

function App() {
  const [route, setRoute] = useState(lireRoute)
  const [etat, setEtat] = useState<EtatSession | null>(null)
  const [erreur, setErreur] = useState('')
  const public_ = ['p', 'e', 'invitation'].includes(route[0])

  useEffect(() => {
    const f = () => setRoute(lireRoute())
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    if (public_ || etat) return
    session.etat().then(
      setEtat,
      (e: Error) => setErreur(e.message),
    )
  }, [public_, etat])

  if (route[0] === 'p') return <PagePartage key={route[1]} id={route[1] ?? ''} />
  if (route[0] === 'e') return <PageEquipe key={route[1]} id={route[1] ?? ''} />
  if (route[0] === 'invitation')
    return <Invitation key={route[1]} jeton={route[1] ?? ''} reussie={() => {
      setEtat(null)
      location.hash = '#/'
    }} />
  if (erreur) return <p className="centre alerte">{erreur}</p>
  if (!etat) return null
  if (!etat.connecte) return <Connexion reussie={() => setEtat(null)} />
  if (route[0] === 'match' && route[1]) return <PageMatch key={route[1]} id={route[1]} />
  return <Accueil {...etat} deconnecter={() => session.fermer().then(() => setEtat({ connecte: false }))} />
}

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
