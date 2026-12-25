import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../i18n/index.ts'
import { caption, describe, playerName } from '../lib/format.ts'
import { chrono, setsWon, type Action, type SharedAnalysis } from '../lib/model.ts'
import { Footer } from './Footer.tsx'
import { Logo } from './Logo.tsx'
import { OpponentAnalysis } from './OpponentAnalysis.tsx'
import { PlayerSheet } from './PlayerSheet.tsx'
import { PlaylistControls } from './PlaylistControls.tsx'
import { Statistics } from './Statistics.tsx'

type Playlist = { title: string; actions: Action[]; i: number }
const OPPONENT = 'opponent'

const memory = {
  read: (key: string) => {
    try { return localStorage.getItem(key) } catch { return null }
  },
  write: (key: string, x: string) => {
    try { localStorage.setItem(key, x) } catch { /* Private browsing: the choice is not remembered. */ }
  },
}

/** A shared match: the team's statistics, or those of one player with her clips. */
export function SharedMatch({ analysis, linkId, clipUrl, title, subtitle }: {
  analysis: SharedAnalysis
  /** Used to remember the chosen player on this device. */
  linkId: string
  clipUrl: (actionId: string) => string
  title: ReactNode
  subtitle: ReactNode
}) {
  const key = `volleysis.selection.${linkId}`
  // The player is remembered by number and name: her id can change from one match to another.
  const [choice, setChoice] = useState(() => memory.read(key) ?? '')
  const [pane, setPane] = useState<'stats' | 'clips'>('stats')
  const [playlist, setPlaylist] = useState<Playlist | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const video = useRef<HTMLVideoElement>(null)

  const { sets } = analysis
  const available = new Set(analysis.clips)
  const present = analysis.players.filter((p) => analysis.actions.some((a) => a.side === 'us' && a.playerId === p.id))
  const onOpponent = !analysis.withTeam || (analysis.withOpponent && choice === OPPONENT)
  const player = onOpponent ? undefined : present.find((p) => playerName(p) === choice)

  useEffect(() => {
    // The team view has no video; a player finds her own.
    const clips = onOpponent || player
      ? chrono(analysis.actions).filter((a) => available.has(a.id) && (onOpponent ? a.side === 'them' : a.side === 'us' && a.playerId === player!.id))
      : []
    setUnavailable(false)
    setPlaylist(clips.length ? { title: onOpponent ? t('All clips') : t('Your clips'), actions: clips, i: 0 } : null)
  }, [analysis, onOpponent, player?.id])

  const current = playlist?.actions[playlist.i]
  const play = (p: Playlist) => {
    if (!p.actions[p.i]) return
    setUnavailable(false)
    setPlaylist(p)
    // The video is replaced on the next render; playing follows the person's gesture.
    requestAnimationFrame(() => video.current?.play().catch(() => {}))
  }
  const goTo = (i: number) => playlist && play({ ...playlist, i })
  const choose = (x: string) => {
    setChoice(x)
    setPane('stats')
    memory.write(key, x)
  }

  return (
    <main className="shared">
      <header className="page-head">
        <Logo />
        <div className="title">
          <h1>{title}</h1>
          <p className="muted">{subtitle}</p>
        </div>
        <b className="big-score">{setsWon(sets)}</b>
      </header>
      <div className="selection">
        {analysis.withTeam && (
          <label>{t('Selection')}{' '}
            <select value={onOpponent ? OPPONENT : player ? choice : ''} onChange={(e) => choose(e.target.value)}>
              <option value="">{t('Whole team')}</option>
              {present.map((p) => <option key={p.id} value={playerName(p)}>{playerName(p)}</option>)}
              {analysis.withOpponent && <option value={OPPONENT}>{t('Opponent: {name}', { name: analysis.opponent })}</option>}
            </select>
          </label>
        )}
        {playlist && (
          <div className="tabs panes" role="group" aria-label={t('Choose the view')}>
            <button aria-pressed={pane === 'stats'} onClick={() => setPane('stats')}>{t('Stats')}</button>
            <button aria-pressed={pane === 'clips'} onClick={() => setPane('clips')}>{t('Clips')} ({playlist.actions.length})</button>
          </div>
        )}
        {!playlist && !player && !onOpponent && available.size > 0 && <span className="muted">{t('Choose your name to see your clips.')}</span>}
        {!playlist && player && <span className="muted">{t('No clip for this match.')}</span>}
      </div>
      <div className={playlist ? `duo pane-${pane}` : ''}>
        {playlist && current && (
          <section className="video-column">
            <video ref={video} src={clipUrl(current.id)} controls playsInline preload="metadata"
              onEnded={() => goTo(playlist.i + 1)} onError={() => setUnavailable(true)} />
            {unavailable && <p className="alert">{t('This clip is no longer available.')}</p>}
            <PlaylistControls title={playlist.title} i={playlist.i} total={playlist.actions.length} goTo={goTo} />
            <ol className="passages">
              {playlist.actions.map((a, i) => (
                <li key={a.id}>
                  <button aria-current={i === playlist.i} onClick={() => goTo(i)}>
                    <span>{t('Set {n}', { n: a.set })}</span>
                    <span>{player ? describe(a) : caption(a, analysis)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section className="shared-stats">
          {onOpponent
            ? <OpponentAnalysis players={analysis.opponentPlayers} actions={analysis.actions} sets={sets} isPlayable={(a) => available.has(a.id)}
                onPlay={available.size ? (actions, title) => {
                  setPane('clips')
                  play({ actions: chrono(actions), title, i: 0 })
                } : undefined} />
            : player
              ? <PlayerSheet key={player.id} player={player} actions={analysis.actions} sets={sets} />
              : <Statistics side="us" players={analysis.players} actions={analysis.actions} sets={sets} />}
        </section>
      </div>
      <Footer />
    </main>
  )
}
