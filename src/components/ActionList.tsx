import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { t } from '../i18n/index.ts'
import { actor, clock, describe, playerName } from '../lib/format.ts'
import { EVENTS, SKILLS, changeSet, chrono, countedPoints, isPoint, pointOf, skillDef, styleLabel, type Action, type Match, type Result, type Side } from '../lib/model.ts'
import { ResultBadge } from './ResultBadge.tsx'

export function ActionList({ side, match, video, videoIndex, update, goTo, latest }: {
  /** Team analysed: the other one stays out of the list. */
  side: Side
  match: Match
  video: RefObject<HTMLVideoElement | null>
  /** Index of the video on screen. */
  videoIndex: number
  update: (f: (m: Match) => Match) => void
  goTo: (a: Action) => void
  latest: string | null
}) {
  const [open, setOpen] = useState<string | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const rows = useMemo(() => {
    const running: Record<number, { us: number; them: number }> = {}
    const points = countedPoints(match)
    return chrono(match.actions).map((a) => {
      const s = (running[a.set] ??= { us: 0, them: 0 })
      const p = points.get(a.id)
      if (p) s[p]++
      return { a, point: p, score: p ? `${s.us}–${s.them}` : '' }
    }).filter(({ a }) => (isPoint(a) ? match.withScore : a.side === side))
  }, [match.actions, match.withScore, side])

  useEffect(() => {
    if (latest) list.current?.querySelector(`[data-id="${latest}"]`)?.scrollIntoView({ block: 'center' })
  }, [latest])

  const change = (id: string, p: Partial<Action>) =>
    update((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, ...p } : a)) }))

  return (
    <>
      <h2>{t('Actions')} <span className="muted">{rows.length || ''}</span></h2>
      {!rows.length && <p className="empty">{t('Recorded actions will appear here. Click an action to watch it again.')}</p>}
      <ol className="list" ref={list}>
        {rows.map(({ a, point, score }) => (
          <li key={a.id} data-id={a.id} className={a.id === latest ? 'recent' : ''}>
            <div className="row">
              <button className="open" onClick={() => goTo(a)}>
                <span className="time">{clock(a.t)}</span>
                {a.result ? <ResultBadge code={a.result} /> : <i />}
                <span className="what">
                  <b>{actor(a, match)}</b> {describe(a, match)}{a.style && <span className="muted"> {t(styleLabel(a.style)).toLowerCase()}</span>}
                </span>
                <span className={`score ${point ?? ''}`}>{score && <small>S{a.set}</small>} {score}</span>
              </button>
              {a.type !== 'substitution' && a.side === side && <button className="star" aria-pressed={!!a.clip} aria-label={t('Keep as a clip')} title={t('Keep as a clip')} onClick={() => change(a.id, { clip: !a.clip })}>{a.clip ? '★' : '☆'}</button>}
              <button className="quiet" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? null : a.id)}>{t('Correct')}</button>
            </div>
            {open === a.id && (
              <Correction a={a} match={match} change={(p) => change(a.id, p)}
                moveToSet={(set) => update((m) => ({ ...m, actions: changeSet(m.actions, a.id, set) }))}
                retime={() => video.current && change(a.id, { t: Math.round(video.current.currentTime * 100) / 100, video: videoIndex || undefined })}
                remove={() => update((m) => ({ ...m, actions: m.actions.filter((x) => x.id !== a.id) }))} />
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

function Correction({ a, match, change, moveToSet, retime, remove }: {
  a: Action
  match: Match
  change: (p: Partial<Action>) => void
  moveToSet: (set: number) => void
  retime: () => void
  remove: () => void
}) {
  const skill = skillDef(a.type)
  const players = a.side === 'us' ? match.players : match.opponentPlayers
  const buttons = <>
    <button onClick={retime}>{t('Move to the current video time')}</button>
    <button className="danger" onClick={remove}>{t('Delete')}</button>
  </>
  if (a.type === 'substitution') {
    const pick = (key: 'playerId' | 'outId', label: string) => (
      <label>{label}
        <select value={a[key]!} onChange={(e) => change({ [key]: e.target.value })}>{match.players.map((p) => <option key={p.id} value={p.id}>{playerName(p)}</option>)}</select>
      </label>
    )
    return <div className="correction">{pick('playerId', t('Comes in'))}{pick('outId', t('Goes out'))}{buttons}</div>
  }
  const changeType = (type: Action['type']) => {
    const s = skillDef(type)
    // A path or a zone no longer makes sense when the skill changes.
    const details = { from: undefined, to: undefined, style: undefined, zone: undefined, forcedPoint: undefined }
    if (!s) return change({ ...details, type, playerId: null, result: null })
    change({
      ...details,
      type,
      playerId: a.playerId ?? (a.side === 'us' ? players[0].id : null),
      result: s.results.some((r) => r.code === a.result) ? a.result : s.results[0].code,
    })
  }
  return (
    <div className="correction">
      <label>{t('Action')}
        <select value={a.type} onChange={(e) => changeType(e.target.value as Action['type'])}>
          {[...SKILLS, ...(match.withScore || !skill ? EVENTS : [])].map((s) => <option key={s.id} value={s.id}>{t(s.label)}</option>)}
        </select>
      </label>
      {skill && <>
        <label>{t('Player')}
          <select value={a.playerId ?? ''} onChange={(e) => change({ playerId: e.target.value || null })}>
            {a.side === 'them' && <option value="">{t('No number')}</option>}
            {players.map((p) => <option key={p.id} value={p.id}>{playerName(p)}</option>)}
          </select>
        </label>
        <label>{t('Result')}
          <select value={a.result ?? ''} onChange={(e) => change({ result: e.target.value as Result })}>
            {skill.results.map((r) => <option key={r.code} value={r.code}>{t(r.label)}</option>)}
          </select>
        </label>
      </>}
      {match.withScore && skill && <label>{t('Point')}
        <select value={pointOf(a) ?? 'none'} onChange={(e) => change({ forcedPoint: e.target.value as Action['forcedPoint'] })}>
          <option value="none">{t('None')}</option>
          <option value="us">{t('For us')}</option>
          <option value="them">{t('For the opponent')}</option>
        </select>
      </label>}
      <label>{t('Set, from here on')}
        <select value={a.set} onChange={(e) => moveToSet(Number(e.target.value))}>
          {Array.from({ length: Math.max(match.settings.maxSets, a.set) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select>
      </label>
      {buttons}
    </div>
  )
}
