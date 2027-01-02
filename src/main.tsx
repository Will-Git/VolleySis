import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow-condensed/latin-600.css'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { HomePage } from './pages/HomePage.tsx'
import { MatchPage } from './pages/MatchPage.tsx'
import './style.css'

const readRoute = () => location.hash.replace(/^#\/?/, '').split('/')

function App() {
  const [[page, id = '', side], setRoute] = useState(readRoute)
  useEffect(() => {
    const f = () => setRoute(readRoute())
    addEventListener('hashchange', f)
    return () => removeEventListener('hashchange', f)
  }, [])
  return page === 'match' && id ? <MatchPage key={id} id={id} side={side === 'them' ? 'them' : 'us'} /> : <HomePage />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
