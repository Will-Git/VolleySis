import { useEffect, useState } from 'react'
import { SharedMatch } from '../components/SharedMatch.tsx'
import { t } from '../i18n/index.ts'
import { longDate } from '../lib/format.ts'
import type { SharedAnalysis } from '../lib/model.ts'
import { shares } from '../lib/storage.ts'

/** Link to a single match. */
export function SharePage({ id }: { id: string }) {
  const [analysis, setAnalysis] = useState<SharedAnalysis | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    shares.open(id).then((a) => {
      setAnalysis(a)
      document.title = `${a.team} – ${a.opponent}`
    }, (e: Error) => setError(t(e.message)))
  }, [id])

  if (error) return <p className="centered alert">{error}</p>
  if (!analysis) return null
  return <SharedMatch analysis={analysis} linkId={id} clipUrl={(a) => shares.clipUrl(id, a)}
    title={`${analysis.team} – ${analysis.opponent}`} subtitle={longDate(analysis.date)} />
}
