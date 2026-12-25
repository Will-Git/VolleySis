import { useCallback, useEffect, useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { fileSize, longDate } from '../lib/format.ts'
import type { Action, Match, Share, TeamLink } from '../lib/model.ts'
import { shares, teamLinks } from '../lib/storage.ts'
import type { RunJob } from './Clips.tsx'
import { ConfirmButton } from './ConfirmButton.tsx'

const day = (iso: string) => longDate(iso.slice(0, 10))

export function Sharing({ match, chosen, fileOf, busy, save, run, cutOne }: {
  match: Match
  chosen: Action[]
  fileOf: (a: Action) => File | undefined
  busy: boolean
  save: () => Promise<void>
  run: RunJob
  cutOne: (a: Action, signal: AbortSignal, onProgress: (x: number) => void) => Promise<Blob>
}) {
  const [target, setTarget] = useState<'team' | 'match'>('team')
  const [statsOnly, setStatsOnly] = useState(false)
  const [withNames, setWithNames] = useState(true)
  const [content, setContent] = useState<'team' | 'opponent' | 'both'>('team')
  const [days, setDays] = useState('90')
  const [list, setList] = useState<Share[]>([])
  const [link, setLink] = useState<TeamLink | null>(null)
  const [error, setError] = useState('')
  const fail = (e: Error) => setError(t(e.message))
  const load = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([shares.list(match.id), teamLinks.find(match.team)])
      setList(l)
      setLink(e)
    } catch (e) {
      fail(e as Error)
    }
  }, [match.id, match.team])
  useEffect(() => void load(), [load])

  const forTeam = target === 'team'
  const published = list.find((p) => p.forTeam)
  const single = list.filter((p) => !p.forTeam)
  const shown = forTeam ? 'team' : content
  // Each player finds her own clips: a point without a player would not appear anywhere.
  const clips = chosen.filter((a) => (a.side === 'them' ? shown !== 'team' : shown !== 'opponent' && a.playerId))
  const ready = clips.every(fileOf)
  // Without the video, an update keeps the clips already sent.
  const possible = clips.length > 0 && (ready || (forTeam && !!published?.clipCount))
  const withClips = possible && !statsOnly

  const create = () => run(async (signal, advance) => {
    await save()
    const p = await shares.create({
      matchId: match.id,
      forTeam,
      withNames,
      withTeam: shown !== 'opponent',
      withOpponent: shown !== 'team',
      clips: withClips ? clips.map((a) => a.id) : [],
      days: withClips && days ? Number(days) : null,
    })
    try {
      const toSend = clips.filter((a) => p.missing.includes(a.id))
      if (!toSend.every(fileOf)) throw new Error(tn(toSend.length, 'Open the match video to cut {n} new clip.', 'Open the match video to cut {n} new clips.'))
      for (const [i, a] of toSend.entries()) {
        const b = await cutOne(a, signal, (x) => advance(t('Clip {i} of {total}', { i: i + 1, total: toSend.length }), (i + x * 0.9) / toSend.length))
        await shares.sendClip(p.id, a.id, b, signal)
      }
      signal.throwIfAborted()
      await shares.publish(p.id)
    } catch (e) {
      await shares.remove(p.id).catch(() => {})
      throw e
    }
    await load()
    return forTeam ? t('Match published for the players.') : t('Link created.')
  })
  const remove = (p: Share) => shares.remove(p.id).then(load, fail)
  const detail = (p: Share) => [
    !p.withClips ? t('Statistics only')
      : p.clipCount ? tn(p.clipCount, 'Statistics and {n} clip ({size})', 'Statistics and {n} clips ({size})', { size: fileSize(p.bytes) })
      : t('Statistics, clips expired'),
    ...(p.withNames ? [] : [t('without names')]),
    ...(p.clipCount && p.clipsExpireAt ? [t('clips until {date}', { date: day(p.clipsExpireAt) })] : []),
  ].join(', ')

  return (
    <section className="sharing">
      <h2>{t('Share')}</h2>
      {link && <ManageLink key={link.id + link.code} link={link} onChange={setLink} onError={fail} />}
      {!link && published && <p>{t('The players’ link is disabled.')} <button onClick={() => teamLinks.create(match.team).then(setLink, fail)}>{t('Create a new link')}</button></p>}
      <fieldset disabled={busy}>
        <div className="tabs" role="group" aria-label={t('Choose how to share')}>
          <button aria-pressed={forTeam} onClick={() => setTarget('team')}>{t('For the players')}</button>
          <button aria-pressed={!forTeam} onClick={() => setTarget('match')}>{t('Link to this match only')}</button>
        </div>
        {forTeam
          ? <p className="muted">{t('One link for the whole season, with the matches you publish. Each player picks her name to see her stats and clips, or looks at the team’s stats. The opponent analysis is never there.')}</p>
          : <label>{t('Content')} <select value={content} onChange={(e) => setContent(e.target.value as typeof content)}>
              <option value="team">{t('Stats of {team}', { team: match.team })}</option>
              <option value="opponent">{t('Analysis of {team}', { team: match.opponent })}</option>
              <option value="both">{t('Both')}</option>
            </select></label>}
        <div className="line">
          <label><input type="radio" name="mode" checked={withClips} disabled={!possible} onChange={() => setStatsOnly(false)} /> {clips.length ? tn(clips.length, 'Statistics and {n} clip', 'Statistics and {n} clips') : t('Statistics and chosen clips')}</label>
          <label><input type="radio" name="mode" checked={!withClips} onChange={() => setStatsOnly(true)} /> {t('Statistics only')}</label>
        </div>
        <div className="line">
          <label><input type="checkbox" checked={withNames} onChange={(e) => setWithNames(e.target.checked)} /> {t('Show the players’ names')}</label>
          {withClips && (
            <label>{t('Keep the clips for')}{' '}
              <select value={days} onChange={(e) => setDays(e.target.value)}>
                {[7, 30, 90].map((n) => <option key={n} value={n}>{t('{n} days', { n })}</option>)}
                <option value="">{t('no limit')}</option>
              </select>
            </label>
          )}
        </div>
        <p className="muted">{t('Anyone with the link can open the page.')} {withClips && t('Make sure the people filmed agree, and their parents if they are minors.')}</p>
        <button className="primary" onClick={create} disabled={!match.actions.length}>{!forTeam ? t('Create the link') : published ? t('Update for the players') : t('Publish for the players')}</button>
      </fieldset>
      {error && <p className="alert" role="alert">{error}</p>}
      {forTeam && published && (
        <ul className="links"><li>
          <span>
            <strong>{published.matchVersion < match.version ? t('Published on {date}, changed since', { date: day(published.createdAt) }) : t('Published on {date}', { date: day(published.createdAt) })}</strong>
            <span className="muted">{detail(published)}</span>
          </span>
          <ConfirmButton label={t('Withdraw this match')} confirmation={t('Confirm')} onConfirm={() => remove(published)} />
        </li></ul>
      )}
      {!forTeam && single.length > 0 && (
        <ul className="links">
          {single.map((p) => (
            <li key={p.id}>
              <span>
                <a href={shares.address(p.id)} target="_blank" rel="noreferrer">{p.withTeam ? (p.withOpponent ? t('Both teams') : match.team) : match.opponent}, {day(p.createdAt)}</a>
                <span className="muted">{detail(p)}</span>
              </span>
              <CopyButton text={shares.address(p.id)} />
              <ConfirmButton label={t('Delete')} confirmation={t('Confirm')} onConfirm={() => remove(p)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return <button onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>{copied ? t('Link copied') : t('Copy the link')}</button>
}

function ManageLink({ link, onChange, onError }: { link: TeamLink; onChange: (l: TeamLink | null) => void; onError: (e: Error) => void }) {
  const [code, setCode] = useState(link.code)
  return (
    <div className="team-link">
      <div className="actions">
        <a href={teamLinks.address(link.id)} target="_blank" rel="noreferrer"><strong>{t('Link for the players of {team}', { team: link.team })}</strong></a>
        <CopyButton text={teamLinks.address(link.id)} />
        <ConfirmButton label={t('Disable')} confirmation={t('Cut access to this link')} onConfirm={() => teamLinks.disable(link.id).then(() => onChange(null), onError)} />
      </div>
      <form className="actions" onSubmit={(e) => {
        e.preventDefault()
        teamLinks.changeCode(link.id, code).then(onChange, onError)
      }}>
        <label>{t('Access code')} <input value={code} placeholder={t('None')} minLength={4} maxLength={40} autoComplete="off" onChange={(e) => setCode(e.target.value)} /></label>
        {code.trim() !== link.code && <button>{code.trim() ? t('Save the code') : t('Remove the code')}</button>}
      </form>
    </div>
  )
}
