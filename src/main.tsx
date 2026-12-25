import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow-condensed/latin-600.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { t } from './i18n/index.ts'
import { session, type SessionState } from './lib/storage.ts'
import { HomePage } from './pages/HomePage.tsx'
import { MatchPage } from './pages/MatchPage.tsx'
import { SharePage } from './pages/SharePage.tsx'
import { InvitationPage, SignInPage } from './pages/SignInPage.tsx'
import { TeamPage } from './pages/TeamPage.tsx'
import './style.css'

const readRoute = () => location.hash.replace(/^#\/?/, '').split('/')

function App() {
  const [[page, id = ''], setRoute] = useState(readRoute)
  const [state, setState] = useState<SessionState | null>(null)
  const [error, setError] = useState('')
  const isPublic = ['share', 'team', 'invitation'].includes(page)

  useEffect(() => {
    const f = () => setRoute(readRoute())
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  useEffect(() => {
    if (isPublic || state) return
    session.state().then(setState, (e: Error) => setError(t(e.message)))
  }, [isPublic, state])

  if (page === 'share') return <SharePage key={id} id={id} />
  if (page === 'team') return <TeamPage key={id} id={id} />
  if (page === 'invitation')
    return <InvitationPage key={id} token={id} onSuccess={() => {
      setState(null)
      location.hash = '#/'
    }} />
  if (error) return <p className="centered alert">{error}</p>
  if (!state) return null
  if (!state.signedIn) return <SignInPage onSuccess={() => setState(null)} />
  if (page === 'match' && id) return <MatchPage key={id} id={id} />
  return <HomePage {...state} onSignOut={() => session.close().then(() => setState({ signedIn: false }))} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
