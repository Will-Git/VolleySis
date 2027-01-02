import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { formatNumber, t } from '../i18n/index.ts'
import { destination, zoneOf } from '../lib/court.ts'
import { EMPTY_DRAFT, bringIn, chooseSkill, finish, pointAt, pressKey, startSubstitution, type ActionEntry, type Draft, type Effect } from '../lib/entry.ts'
import { clock, describe, playerName } from '../lib/format.ts'
import { EVENTS, SKILLS, STYLES, hasPath, type Match, type Player, type Side } from '../lib/model.ts'
import type { Formation } from '../lib/rotation.ts'
import { Arrow, Court, useRotation } from './Court.tsx'
import { ResultBadge } from './ResultBadge.tsx'

const keepFocus = (e: MouseEvent) => e.preventDefault()
const PAUSE_KEY = 'volleysis.pause'

export function EntryPanel({ side, match, video, active, videoId, courtSlot, set, onSet, onScore, onCourt, formation, onLineup, onRecord, onUndo, onStart }: {
  /** Team analysed. */
  side: Side
  match: Match
  video: RefObject<HTMLVideoElement | null>
  active: boolean
  /** Changing video drops the entry in progress. */
  videoId: string
  /** Where to show the court: beside the video, to keep both in sight. */
  courtSlot: HTMLElement | null
  /** Set given to an action recorded at this moment of the video. */
  set: number
  onSet: (n: number) => void
  /** Starts or stops counting the points. */
  onScore: (x: boolean) => void
  /** Players on the court, when the lineup is known. */
  onCourt: string[] | null
  /** Rotations of both teams, when the starting positions are known. */
  formation: Formation | null
  onLineup: () => void
  onRecord: (a: ActionEntry, t: number) => void
  onUndo: () => void
  /** Called when an entry starts. */
  onStart: () => void
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  // 'non' was written by the first trial versions.
  const [pause, setPause] = useState(() => !['no', 'non'].includes(localStorage.getItem(PAUSE_KEY) ?? ''))
  const [speed, setSpeed] = useState(() => video.current?.playbackRate ?? 1)
  const { rotation, rotate } = useRotation()
  const resume = useRef(false)

  // Substitutes stay out of the list: they only appear to come in for someone.
  const placed = onCourt?.join()
  const [players, bench] = useMemo((): [Player[], Player[]] => {
    if (side === 'them') return [match.opponentPlayers, []]
    if (placed === undefined) return [match.players, []]
    const ids = placed.split(',')
    return [
      ids.flatMap((id) => match.players.find((p) => p.id === id) ?? []),
      match.players.filter((p) => !ids.includes(p.id)),
    ]
  }, [side, match.players, match.opponentPlayers, placed])

  useEffect(() => {
    setDraft(EMPTY_DRAFT)
    resume.current = false
  }, [videoId])
  const now = () => video.current?.currentTime ?? 0

  const apply = useCallback((e: Effect | null) => {
    const v = video.current
    if (!e || !v) return
    if (e.kind === 'error') return setMessage({ text: t(e.message, e.params), error: true })
    onStart()
    if (e.kind === 'action') {
      onRecord(e.action, e.t)
      const a = e.action
      let what: string
      if (a.type === 'substitution') what = t('{incoming} comes in for {outgoing}', { incoming: a.incoming, outgoing: a.outgoing })
      else {
        const number = 'number' in a ? `${a.number ?? '?'}, ` : ''
        what = number + describe({ id: '', t: 0, set: 1, side, playerId: null, result: null, ...a }).toLowerCase()
      }
      setMessage({ text: t('Recorded at {time}: {what}', { time: clock(e.t), what }), error: false })
    } else setMessage(null)
    const next = e.kind === 'draft' ? e.draft : EMPTY_DRAFT
    if (next.t !== null && pause && !v.paused) {
      resume.current = true
      v.pause()
    }
    if (next.t === null && resume.current) {
      resume.current = false
      v.play().catch(() => {})
    }
    setDraft(next)
  }, [video, onStart, onRecord, pause, side])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('input, select, textarea, dialog')) return
      const v = video.current
      if (!v) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return onUndo()
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const take = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === ' ') {
        if (target.closest('button, summary, a')) return
        take()
        return void (v.paused ? v.play().catch(() => {}) : v.pause())
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        take()
        v.currentTime += (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 3)
        return
      }
      const effect = pressKey(draft, { key: e.key, code: e.code }, v.currentTime, players, side, bench, match.withScore)
      if (!effect) return
      e.preventDefault()
      apply(effect)
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  }, [active, draft, players, bench, side, match.withScore, apply, onUndo, video])

  const skill = SKILLS.find((s) => s.id === draft.skill)
  const player = players.find((p) => String(p.number) === draft.number)
  const withPath = side === 'them' && !!skill && hasPath(skill.id)
  const withZone = side === 'us' && skill?.id === 'setting'
  const substituting = draft.incoming !== undefined
  const change = (d: Draft) => apply({ kind: 'draft', draft: d })
  const canComeIn = bench.length ? bench : players.filter((p) => p !== player)

  const hint = substituting ? t('Number of the player coming in, then Enter if needed.')
    : withPath
    ? !draft.from ? t('Click the court: where does the ball start?') : !draft.to ? t('And where does it land?') : t('Only the result is left.')
    : withZone ? t('Zone played (optional), then result.')
    : skill ? t('Choose the result.')
    : draft.t !== null ? t('Choose the skill.')
    : side === 'us' ? t('Number, skill, result. Example: 7 A 4 when number 7 scores with an attack.')
    : t('Number if you see it, skill, start and end on the court, result. Or click the court directly: from the end line for a serve, closer to the net for an attack.')

  const jersey = (p: Player, onClick: () => void) => (
    <button key={p.id} aria-pressed={player === p} onClick={onClick}><b>{p.number}</b>{p.name && <span>{p.name}</span>}</button>
  )

  return (
    <div className="entry" onMouseDown={(e) => (e.target as HTMLElement).closest('button') && keepFocus(e)}>
      <fieldset disabled={!active}>
        <div className="bar">
          <h2>{side === 'us' ? match.team : match.opponent}</h2>
          {side === 'us'
            ? <button className={onCourt && (!match.withScore || formation || !Object.keys(match.rotations ?? {}).length) ? 'quiet' : 'primary'} onClick={onLineup}>{onCourt ? t('Lineup') : t('Choose the lineup')}</button>
            : match.withScore && <button className="quiet" onClick={onLineup}>{t('Their rotation')}</button>}
          {formation && <span className="formation" title={t('Position of the setters: our team, then the opponent. The dot shows who serves.')}>{(['us', 'them'] as const).map((s) => <span key={s} className={formation.serving === s ? 'serving' : ''}>{formation[s] ? `P${formation[s]}` : '–'}</span>)}</span>}
          <label>{t('Set number')} <select value={set} onChange={(e) => {
            onSet(Number(e.target.value))
            e.target.blur()
          }}>
            {Array.from({ length: Math.max(match.settings.maxSets, set) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select></label>
          <button disabled={set >= match.settings.maxSets} onClick={() => onSet(set + 1)}>{t('Next set')}</button>
        </div>
        <div className={`entry-body ${withZone ? 'with-court' : ''}`}>
          <div className="pads">
            <ol className="trail" aria-hidden>
              <li className={draft.number ? 'done' : ''}>{draft.number ? playerName(player) || draft.number : t('Player')}</li>
              {substituting
                ? <li className={draft.incoming ? 'done' : ''}>{draft.incoming ? `${draft.incoming}…` : t('Who comes in?')}</li>
                : <>
                  <li className={skill ? 'done' : ''}>{skill ? t(skill.label) : t('Skill')}</li>
                  {withPath && <li className={draft.to ? 'done' : ''}>{draft.from ? `${zoneOf(draft.from)} → ${draft.to ? t(String(destination(draft.to))) : '?'}` : t('Path')}</li>}
                  {withZone && <li className={draft.zone ? 'done' : ''}>{draft.zone ? t('Zone {n}', { n: draft.zone }) : t('Zone')}</li>}
                  <li>{t('Result')}</li>
                </>}
            </ol>
            <div className="jerseys">
              {substituting
                ? <>{player && jersey(player, () => change({ ...draft, incoming: undefined }))}{canComeIn.map((p) => jersey(p, () => apply(bringIn(draft, p.number, now()))))}</>
                : players.map((p) => jersey(p, () => change({ ...draft, number: String(p.number), t: draft.t ?? now() })))}
              {side === 'them' && draft.number && !player && <button aria-pressed><b>{draft.number}</b><span>{t('new')}</span></button>}
              {side === 'them' && !players.length && !draft.number && <span className="muted">{t('Type a number: the player is added automatically.')}</span>}
            </div>
            <div className="pad skills">
              {SKILLS.map((s) => (
                <button key={s.id} aria-pressed={skill?.id === s.id} onClick={() => apply(chooseSkill(draft, s.id, now(), players, side))}>
                  {t(s.label)} <kbd>{s.key.toUpperCase()}</kbd>
                </button>
              ))}
            </div>
            {withPath && (
              <div className="pad styles">
                {STYLES[skill.id]!.map((s) => <button key={s.id} aria-pressed={draft.style === s.id} onClick={() => change({ ...draft, style: draft.style === s.id ? undefined : s.id })}>{t(s.label)}</button>)}
              </div>
            )}
            {(skill || side === 'us' || match.withScore) && <div className={`pad ${skill ? 'results' : 'events'}`}>
              {skill ? skill.results.map((r, i) => (
                <button key={r.code} onClick={() => apply(finish(draft, r.code, now()))}><ResultBadge code={r.code} /> {t(r.label)} <kbd>{i + 1}</kbd></button>
              )) : <>{match.withScore && EVENTS.map((ev) => (
                <button key={ev.id} onClick={() => apply({ kind: 'action', t: draft.t ?? now(), action: { type: ev.id } })}>{t(ev.label)} <kbd>{ev.key.toUpperCase()}</kbd></button>
              ))}
              {side === 'us' && <button aria-pressed={substituting} title={t('First choose the player going out')} onClick={() => apply(startSubstitution(draft, now(), players))}>{t('Substitution')} <kbd>C</kbd></button>}</>}
            </div>}
            <p className="hint">{hint}{draft.t !== null && <span className="muted"> {t('At {time}, Esc to cancel.', { time: clock(draft.t) })}</span>}</p>
            <p className={`message ${message?.error ? 'alert' : 'muted'}`} role="status">
              {message?.text ?? (side === 'us' && !onCourt ? t('Choose the lineup to leave the substitutes out of this list.') : '')}
            </p>
          </div>
          {side === 'them' && active && courtSlot && createPortal(
            <div className="entry-court">
              <Court rotation={rotation} label={t('Court: click the start, then the end')} serveArea onPoint={(p) => change(pointAt(draft, p, now()))}>
                {draft.from && !draft.to && <circle className="start" cx={draft.from[0]} cy={draft.from[1]} r={0.35} />}
                {draft.from && draft.to && <Arrow from={draft.from} to={draft.to} className="won" />}
              </Court>
              <button onClick={rotate}>{t('Rotate the court')}</button>
            </div>,
            courtSlot,
          )}
          {withZone && (
            <div className="entry-court half-court">
              <Court label={t('Zone played')} onZone={(z) => change({ ...draft, zone: z })} zones={{ side: 'us', text: String, active: draft.zone }} />
            </div>
          )}
        </div>
        <div className="options">
          <label><input type="checkbox" checked={pause} onChange={(e) => {
            setPause(e.target.checked)
            localStorage.setItem(PAUSE_KEY, e.target.checked ? 'yes' : 'no')
            e.target.blur()
          }} /> {t('Pause while recording an action')}</label>
          <label title={t('Adds two buttons, F and V, to give a point to either team. The rotations follow from it.')}><input type="checkbox" checked={match.withScore} onChange={(e) => {
            onScore(e.target.checked)
            e.target.blur()
          }} /> {t('Keep the score by hand')}</label>
          <label>{t('Speed')} <select value={speed} onChange={(e) => {
            const x = Number(e.target.value)
            setSpeed(x)
            if (video.current) video.current.playbackRate = video.current.defaultPlaybackRate = x
            e.target.blur()
          }}>{[0.5, 0.75, 1, 1.25, 1.5, 2].map((x) => <option key={x} value={x}>× {formatNumber(x, Number.isInteger(x) ? 0 : Number.isInteger(x * 2) ? 1 : 2)}</option>)}</select></label>
          <details className="menu up">
            <summary>{t('Shortcuts')}</summary>
            <dl>
              {[
                [t('Space'), t('Play or pause')],
                ['← →', t('Back or forward 3 s, 10 s with Shift')],
                ['7 A 4', t('Number, skill, result')],
                ...(side === 'us' ? [['7 C 12', t('12 comes in for 7')]] : []),
                ...(match.withScore ? [['F V', t('Point for us, point for them')]] : []),
                [t('Esc'), t('Drop the entry')],
                ['Ctrl + Z', t('Undo the last action')],
              ].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            </dl>
          </details>
        </div>
      </fieldset>
    </div>
  )
}
