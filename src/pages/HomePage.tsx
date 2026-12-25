import { useEffect, useRef, useState } from 'react'
import { Accounts } from '../components/Accounts.tsx'
import { Footer } from '../components/Footer.tsx'
import { Logo } from '../components/Logo.tsx'
import { MatchForm } from '../components/MatchForm.tsx'
import { t, tn } from '../i18n/index.ts'
import { longDate } from '../lib/format.ts'
import { upgradeMatch } from '../lib/legacy.ts'
import { DEFAULT_SETTINGS, INVALID_MATCH, setsWon, validateMatch, type Match, type MatchSummary } from '../lib/model.ts'
import { isSample, sampleMatch } from '../lib/sample.ts'
import { TRIAL, matches } from '../lib/storage.ts'

export function HomePage({ username, admin, onSignOut }: { username: string; admin: boolean; onSignOut: () => void }) {
  const [list, setList] = useState<MatchSummary[] | null>(null)
  const [draft, setDraft] = useState<Match | null>(null)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.title = 'VolleySis'
    matches.list().then(
      (l) => setList(l.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))),
      (e: Error) => setError(t(e.message)),
    )
  }, [])

  const create = async (m: Match) => {
    try {
      await matches.save(m)
      location.hash = `#/match/${m.id}`
    } catch (e) {
      setError(t((e as Error).message))
    }
  }
  // The latest match of each team is the template for its roster and settings.
  const templates = [...new Map((list ?? []).filter((m) => !isSample(m.team)).reverse().map((m) => [m.team, m.id]))].reverse()
  const prepare = async () => {
    const last = templates[0] ? await matches.read(templates[0][1]).catch(() => null) : null
    setDraft({
      id: crypto.randomUUID(),
      version: 0,
      updatedAt: '',
      date: new Date().toLocaleDateString('sv-SE'),
      team: last?.team ?? '',
      opponent: '',
      players: last?.players ?? [],
      opponentPlayers: [],
      actions: [],
      settings: last?.settings ?? DEFAULT_SETTINGS,
      videos: [],
    })
  }
  const importFile = async (f: File) => {
    setError('')
    try {
      const m = validateMatch(upgradeMatch(JSON.parse(await f.text())))
      await create({ ...m, id: crypto.randomUUID(), version: 0 })
    } catch {
      setError(t(INVALID_MATCH))
    }
  }

  return (
    <main className="home">
      <header className="page-head">
        <h1><Logo /></h1>
        {!TRIAL && <div className="actions"><span className="muted">{username}</span><button className="quiet" onClick={onSignOut}>{t('Sign out')}</button></div>}
      </header>
      {TRIAL && <p className="note">{t('Trial version: the matches stay in this browser. Export them to use them elsewhere. Sharing by link comes with the version installed on a server.')}</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" onClick={prepare} disabled={!list}>{t('New match')}</button>
        <button onClick={() => file.current!.click()}>{t('Import a match')}</button>
        <button onClick={() => create(sampleMatch(crypto.randomUUID()))}>{t('See a sample match')}</button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) importFile(f)
        }} />
      </div>
      {list?.length === 0 && <p className="empty">{t('No match yet. Create your first match, then open its video to record the actions.')}</p>}
      <ul className="matches">
        {list?.map((m) => (
          <li key={m.id}>
            <a href={`#/match/${m.id}`}>
              <span className="fixture">
                <strong>{m.team} – {m.opponent}</strong>
                <span className="muted">{longDate(m.date)}, {tn(m.actionCount, '{n} action', '{n} actions')}</span>
              </span>
              {m.sets.length > 0 && (
                <span className="final-score">
                  <b className="big-score">{setsWon(m.sets)}</b>
                  <span className="muted">{m.sets.map((s) => `${s.us}-${s.them}`).join('  ')}</span>
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
      {admin && <Accounts me={username} />}
      <Footer />
      {draft && <MatchForm title={t('New match')} match={draft} templates={templates} onSubmit={create} onClose={() => setDraft(null)} />}
    </main>
  )
}
