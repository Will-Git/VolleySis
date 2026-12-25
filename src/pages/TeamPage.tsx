import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Logo } from '../components/Logo.tsx'
import { SharedMatch } from '../components/SharedMatch.tsx'
import { t } from '../i18n/index.ts'
import { longDate } from '../lib/format.ts'
import type { SharedAnalysis, SharedTeam } from '../lib/model.ts'
import { ApiError, teamLinks } from '../lib/storage.ts'

/** The players' link: every published match of their team. */
export function TeamPage({ id }: { id: string }) {
  const [team, setTeam] = useState<SharedTeam | null>(null)
  const [matchId, setMatchId] = useState('')
  const [open, setOpen] = useState<{ id: string; analysis: SharedAnalysis } | null>(null)
  const [codeNeeded, setCodeNeeded] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => teamLinks.open(id).then((e) => {
    setCodeNeeded(false)
    setTeam(e)
    setMatchId(e.matches[0]?.id ?? '')
    document.title = e.team
  }, (e: Error) => (e instanceof ApiError && e.status === 401 ? setCodeNeeded(true) : setError(t(e.message)))), [id])
  useEffect(() => void load(), [load])
  useEffect(() => {
    if (!matchId) return
    let current = true
    teamLinks.match(id, matchId).then(
      (analysis) => current && setOpen({ id: matchId, analysis }),
      (e: Error) => current && setError(t(e.message)),
    )
    return () => void (current = false)
  }, [id, matchId])

  if (error) return <p className="centered alert">{error}</p>
  if (codeNeeded) return <CodeForm id={id} onSuccess={load} />
  if (!team) return null
  if (!team.matches.length) return <main className="sign-in"><Logo /><p>{t('No match of {team} is published yet.', { team: team.team })}</p></main>
  if (!open) return null
  return (
    <SharedMatch analysis={open.analysis} linkId={id} clipUrl={(a) => teamLinks.clipUrl(id, open.id, a)}
      title={team.team}
      subtitle={
        <select aria-label={t('Match')} value={matchId} onChange={(e) => setMatchId(e.target.value)}>
          {team.matches.map((m) => <option key={m.id} value={m.id}>{m.opponent}, {longDate(m.date)}</option>)}
        </select>
      } />
  )
}

function CodeForm({ id, onSuccess }: { id: string; onSuccess: () => void }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    teamLinks.giveCode(id, code).then(onSuccess, (x: Error) => setError(t(x.message)))
  }
  return (
    <main className="sign-in">
      <Logo />
      <form onSubmit={submit}>
        <label>{t('Team code')}<input required autoFocus autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
        <button className="primary">{t('Open')}</button>
        {error && <p className="alert" role="alert">{error}</p>}
      </form>
    </main>
  )
}
