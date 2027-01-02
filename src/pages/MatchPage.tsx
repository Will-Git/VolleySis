import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActionList } from '../components/ActionList.tsx'
import { Clips } from '../components/Clips.tsx'
import { ConfirmButton } from '../components/ConfirmButton.tsx'
import { EntryPanel } from '../components/EntryPanel.tsx'
import { Logo } from '../components/Logo.tsx'
import { MatchForm } from '../components/MatchForm.tsx'
import { OpponentAnalysis } from '../components/OpponentAnalysis.tsx'
import { PlaylistControls } from '../components/PlaylistControls.tsx'
import { Statistics } from '../components/Statistics.tsx'
import { FolderNote, useFolder } from '../components/Folder.tsx'
import { LineupDialog } from '../components/LineupDialog.tsx'
import { VideoManager, VideoTabs } from '../components/Videos.tsx'
import { t } from '../i18n/index.ts'
import { encode, toDataVolley } from '../lib/datavolley.ts'
import { download } from '../lib/download.ts'
import type { ActionEntry } from '../lib/entry.ts'
import { fileSize } from '../lib/format.ts'
import { addVideos, chrono, clipRange, isPoint, playersOnCourt, scoreText, scores, setAt, type Action, type Player, type Side, type Video } from '../lib/model.ts'
import { formationAt, rallies } from '../lib/rotation.ts'
import { clipFiles, matches, videoFiles } from '../lib/storage.ts'
import { useMatch, type SaveState } from '../lib/useMatch.ts'

type Tab = 'entry' | 'stats' | 'clips'
const STATES: Record<SaveState, string> = { saved: 'Saved in the folder', saving: 'Saving…', error: 'Not saved, trying again…', conflict: 'Changed elsewhere' }

// Not yet part of the TypeScript library.
type PermissionHandle = FileSystemFileHandle & Record<'queryPermission' | 'requestPermission', (o: { mode: 'read' }) => Promise<PermissionState>>
type FilePicker = (o: object) => Promise<FileSystemFileHandle[]>

/** The player may still be reading the video it is leaving. */
const release = (url: string) => void setTimeout(() => URL.revokeObjectURL(url), 5000)

/** One match, analysed one team at a time: each side has its own recording, statistics and clips. */
export function MatchPage({ id, side }: { id: string; side: Side }) {
  const { match, state, error, update, save } = useMatch(id)
  const [tab, setTab] = useState<Tab>('entry')
  const [editing, setEditing] = useState(false)
  const [files, setFiles] = useState<Record<string, File>>({})
  const [known, setKnown] = useState<Record<string, FileSystemFileHandle>>({})
  const [url, setUrl] = useState('')
  /** Saved clip played when the video of its action is not open. */
  const [clip, setClip] = useState<{ id: string; url: string } | null>(null)
  const folder = useFolder()
  const [videoAlert, setVideoAlert] = useState('')
  /** Video on screen, by id: its index changes when another one is added before it. */
  const [videoId, setVideoId] = useState('')
  const [dialog, setDialog] = useState<'videos' | 'lineup' | null>(null)
  const [playlist, setPlaylist] = useState<{ title: string; actions: Action[]; i: number } | null>(null)
  const [latest, setLatest] = useState<string | null>(null)
  /** Set chosen by hand for the next action. Otherwise it follows the actions around. */
  const [chosenSet, setChosenSet] = useState<number | null>(null)
  const [courtSlot, setCourtSlot] = useState<HTMLElement | null>(null)
  const [, refresh] = useState(0)
  const video = useRef<HTMLVideoElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  /** Where to go in the video being loaded. */
  const pending = useRef<{ t: number; play: boolean } | null>(null)
  const positions = useRef<Record<string, number>>({})

  const videos = match?.videos ?? []
  const vi = Math.max(0, videos.findIndex((v) => v.id === videoId))
  const current = videos[vi]
  const file = current && files[current.id]

  // Finds the videos opened before, and reopens those the browser still allows.
  const ids = videos.map((v) => v.id).join()
  useEffect(() => {
    let alive = true
    for (const videoId of ids.split(',').filter(Boolean)) void videoFiles.find(id, videoId).then(async (h) => {
      if (!h || !alive) return
      setKnown((c) => ({ [videoId]: h, ...c }))
      if ((await (h as PermissionHandle).queryPermission({ mode: 'read' })) !== 'granted') return
      const f = await h.getFile()
      if (alive) setFiles((x) => ({ [videoId]: f, ...x }))
    }).catch(() => {})
    return () => void (alive = false)
  }, [id, ids])
  // A video placed next to the match, on this computer or another one, opens by itself.
  useEffect(() => {
    let alive = true
    if (folder.state === 'open') for (const v of videos) void clipFiles.read(id, v.name).then((f) => {
      if (f && alive && f.size === v.size) setFiles((x) => ({ [v.id]: f, ...x }))
    })
    return () => void (alive = false)
  }, [id, ids, folder.state])
  useEffect(() => () => void (clip && release(clip.url)), [clip])
  useEffect(() => {
    if (!file) return setUrl('')
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => release(u)
  }, [file])
  const analysis = side === 'us' ? t('My team') : t('Opponent')
  useEffect(() => {
    // Also the name of a PDF.
    if (match) document.title = `${match.team} – ${match.opponent}, ${analysis.toLowerCase()}`
  }, [match?.team, match?.opponent, analysis])
  useEffect(() => {
    setPlaylist(null)
    setLatest(null)
  }, [side])
  useEffect(() => setChosenSet(null), [side, current?.id])

  const rememberPosition = () => {
    if (current && video.current) positions.current[current.id] = video.current.currentTime
  }
  const show = (i: number) => {
    const v = videos[i]
    if (!v || i === vi) return
    setClip(null)
    rememberPosition()
    pending.current ??= { t: positions.current[v.id] ?? 0, play: false }
    setVideoAlert('')
    setVideoId(v.id)
  }
  /** Sorts the chosen files: a known video is reopened, the others are added to the match. */
  const receive = (received: { file: File; handle?: FileSystemFileHandle }[], target?: Video) => {
    if (!match || !received.length) return
    setVideoAlert('')
    const placed = received.map((r) => {
      const same = match.videos.find((v) => v.name === r.file.name && v.size === r.file.size)
      return { ...r, id: same?.id ?? (target && received.length === 1 ? target.id : crypto.randomUUID()) }
    })
    const only = placed.length === 1 ? placed[0] : null
    if (target && only?.id === target.id && only.file.size !== target.size) {
      const used = match.actions.some((a) => (a.video ?? 0) === vi)
      if (used) setVideoAlert(t('This is not the file used to record the actions ({name}, {size}). The recorded times may be off.', { name: target.name, size: fileSize(target.size) }))
      else update((m) => ({ ...m, videos: m.videos.map((v) => (v.id === target.id ? { ...v, name: only.file.name, size: only.file.size } : v)) }))
    }
    const added = placed.filter((p) => !match.videos.some((v) => v.id === p.id))
    if (added.length) update((m) => addVideos(m, added.map((p) => ({ id: p.id, name: p.file.name, size: p.file.size }))))
    setFiles((x) => ({ ...x, ...Object.fromEntries(placed.map((p) => [p.id, p.file])) }))
    for (const p of placed) if (p.handle) void videoFiles.remember(id, p.id, p.handle)
    // A video added alone is shown; several at once leave the first one on screen.
    if (only && match.videos.length) {
      rememberPosition()
      setVideoId(only.id)
    }
  }
  const pickTarget = useRef<Video | undefined>(undefined)
  const pick = async (target?: Video) => {
    pickTarget.current = target
    const picker = (window as { showOpenFilePicker?: FilePicker }).showOpenFilePicker
    if (!picker) return fileInput.current!.click()
    try {
      const l = await picker({ multiple: true, types: [{ description: t('Video'), accept: { 'video/*': ['.mp4', '.mov', '.m4v', '.mkv', '.webm'] } }] })
      receive(await Promise.all(l.map(async (handle) => ({ file: await handle.getFile(), handle }))), target)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') fileInput.current!.click()
    }
  }
  const toReopen = videos.filter((v) => known[v.id] && !files[v.id])
  const reopen = async () => {
    // The browser asks for one video at a time: the one on screen goes first.
    for (const v of [...toReopen].sort((a, b) => Number(b.id === current?.id) - Number(a.id === current?.id))) {
      try {
        const h = known[v.id] as PermissionHandle
        if ((await h.requestPermission({ mode: 'read' })) !== 'granted') return
        const f = await h.getFile()
        setFiles((x) => ({ ...x, [v.id]: f }))
      } catch (e) {
        // Another request may need another click: the video stays on offer.
        if ((e as Error).name === 'SecurityError') return
        setKnown(({ [v.id]: _, ...rest }) => rest)
        setVideoAlert(t('{name} was moved or deleted. Choose it again.', { name: v.name }))
      }
    }
  }

  const settings = match?.settings
  const isOpen = (a: Action) => !!files[videos[a.video ?? 0]?.id]
  const hasClip = (a: Action) => folder.state === 'open' && !!match?.clipFiles?.[a.id]
  /** Without the video, the saved clip of the action takes its place. */
  const playClip = (a: Action) => {
    if (isOpen(a) || !hasClip(a)) return false
    setVideoId(videos[a.video ?? 0]?.id ?? '')
    void clipFiles.read(id, match!.clipFiles![a.id].name).then((f) => {
      if (f) setClip({ id: a.id, url: URL.createObjectURL(f) })
      else setVideoAlert(t('The file of this clip is no longer in the folder.'))
    })
    return true
  }
  const seek = (a: Action) => {
    if (!settings) return
    const { start } = clipRange(a, settings)
    const i = a.video ?? 0
    if (playClip(a)) return
    setClip(null)
    pending.current = { t: start, play: true }
    if (i !== vi) return show(i)
    const v = video.current
    if (!v || !v.readyState) return
    pending.current = null
    v.currentTime = start
    v.play().catch(() => {})
  }
  const onLoaded = () => {
    const [v, where] = [video.current!, pending.current]
    pending.current = null
    if (!where) return
    v.currentTime = where.t
    if (where.play) v.play().catch(() => {})
  }

  const play = (actions: Action[], title: string) => {
    const watchable = actions.filter((a) => isOpen(a) || hasClip(a))
    const l = chrono(watchable.length ? watchable : actions)
    setPlaylist({ title, actions: l, i: 0 })
    if (l[0]) seek(l[0])
  }
  const goTo = (i: number) => {
    if (!playlist?.actions[i]) return
    setPlaylist({ ...playlist, i })
    seek(playlist.actions[i])
  }

  /** Set and players at the time shown by the video. Recorded times are rounded: round up to include them. */
  const situation = () => {
    if (!match) return null
    const here = { t: Math.ceil((video.current?.currentTime ?? 0) * 100) / 100, video: vi }
    const set = chosenSet ?? setAt(here, match)
    return { set, onCourt: playersOnCourt(match, set, here), formation: formationAt(match, set, here) }
  }
  const now = situation()

  const onTime = () => {
    const v = video.current
    // The list of players follows the video: refresh when a recorded substitution or a new set goes by.
    if (JSON.stringify(situation()) !== JSON.stringify(now)) refresh((n) => n + 1)
    const a = playlist?.actions[playlist.i]
    if (!v || !a || v.seeking || !match || pending.current || (a.video ?? 0) !== vi) return
    const { start, end } = clipRange(a, match.settings, v.duration)
    // The person moved elsewhere in the video: stop the playlist.
    if (v.currentTime < start - 1.5 || v.currentTime > end + 1.5) setPlaylist(null)
    else if (v.currentTime >= end && !v.paused) {
      if (playlist.i + 1 < playlist.actions.length) goTo(playlist.i + 1)
      else v.pause()
    }
  }

  const record = useCallback((entry: ActionEntry, time: number) => {
    const newId = crypto.randomUUID()
    update((m) => {
      const common = { id: newId, t: Math.round(time * 100) / 100, ...(vi && { video: vi }), set: chosenSet ?? setAt({ t: time, video: vi }, m) }
      if (entry.type === 'substitution') {
        const playerId = (n: number) => m.players.find((p) => p.number === n)!.id
        return { ...m, actions: [...m.actions, { ...common, side: 'us', type: 'substitution', playerId: playerId(entry.incoming), outId: playerId(entry.outgoing), result: null }] }
      }
      if (!('number' in entry))
        return { ...m, actions: [...m.actions, { ...common, side, type: entry.type, playerId: null, result: null }] }
      const { number, ...skill } = entry
      const roster = side === 'us' ? m.players : m.opponentPlayers
      const same = roster.find((p) => p.number === number)
      // An opponent joins the roster the first time her number is recorded.
      const added: Player[] = same || number === null ? [] : [{ id: crypto.randomUUID(), number, name: '', position: '' }]
      return {
        ...m,
        opponentPlayers: [...m.opponentPlayers, ...added].sort((a, b) => a.number - b.number),
        actions: [...m.actions, { ...common, side, ...skill, playerId: (same ?? added[0])?.id ?? null }],
      }
    })
    setLatest(newId)
    setChosenSet(null)
  }, [update, vi, side, chosenSet])
  const undo = useCallback(() => {
    // Actions are stored in the order they were recorded: the last one is the latest. The other analysis is left alone.
    update((m) => {
      const last = m.actions.findLast((a) => a.side === side && (m.withScore || !isPoint(a)))
      return { ...m, actions: m.actions.filter((a) => a !== last) }
    })
    setLatest(null)
  }, [update, side])
  const stopPlaylist = useCallback(() => setPlaylist(null), [])

  const all = useMemo(() => (match ? scores(match) : []), [match])
  /** Sets in which this team was recorded. */
  const sets = all.filter((s) => match!.actions.some((a) => a.set === s.set && a.side === side && !isPoint(a)))
  const points = useMemo(() => (match ? rallies(match) : []), [match])

  if (error) return <p className="centered alert">{t(error)} <a href="#/">{t('Back to the matches')}</a></p>
  if (!match || !now) return null

  const remove = async () => {
    await save().catch(() => {})
    try {
      await matches.remove(id)
    } catch (e) {
      return setVideoAlert(t((e as Error).message))
    }
    await videoFiles.forget(id)
    location.hash = '#/'
  }
  /** A point may come from the other analysis, which has its own clips. */
  const own = (list: Action[]) => list.filter((a) => a.side === side)
  const keep = (list: Action[]) => {
    const ids = new Set(own(list).map((a) => a.id))
    update((m) => ({ ...m, actions: m.actions.map((a) => (ids.has(a.id) ? { ...a, clip: true } : a)) }))
  }
  const clipCount = match.actions.filter((a) => a.clip && a.side === side).length
  const toKeep = own(playlist?.actions ?? []).filter((a) => !match.actions.find((x) => x.id === a.id)?.clip) ?? []
  const tabs = [
    ['entry', t('Recording')],
    ['stats', t('Statistics')],
    ['clips', `${t('Clips')}${clipCount ? ` (${clipCount})` : ''}`],
  ] as const

  return (
    <main className={`match tab-${tab} ${playlist ? 'playing' : ''}`}>
      <header className="match-bar">
        <a href="#/" aria-label={t('Back to the matches')}><Logo /></a>
        <h1>{match.team} – {match.opponent}</h1>
        {/* Keeps the focus off the buttons: Space goes on playing the video. */}
        <div className="tabs sides" onMouseDown={(e) => e.preventDefault()} role="group" aria-label={t('Team analysed')}>
          {(['us', 'them'] as const).map((s) => <button key={s} aria-pressed={side === s} title={s === 'us' ? match.team : match.opponent} onClick={() => (location.hash = `#/match/${id}/${s}`)}>{s === 'us' ? t('My team') : t('Opponent')}</button>)}
        </div>
        <div className="scores">
          {tab === 'entry' && all.filter(scoreText).map((s) => <span key={s.set}><small>{t('Set {n}', { n: s.set })}</small><b>{scoreText(s)}</b></span>)}
        </div>
        <nav onMouseDown={(e) => e.preventDefault()}>
          {tabs.map(([x, label]) => <button key={x} aria-pressed={tab === x} onClick={() => setTab(x)}>{label}</button>)}
        </nav>
        <span className={`save-state ${state}`} role="status">{state === 'saved' && folder.state !== 'open' ? t('Saved in this browser') : t(STATES[state])}</span>
        <details className="menu">
          <summary>{t('Match')}</summary>
          <div>
            <button onClick={() => setEditing(true)}>{t('Edit the roster and the format')}</button>
            <button onClick={() => pick()}>{t('Add videos')}</button>
            {videos.length > 0 && <button onClick={() => setDialog('videos')}>{t('Manage the videos')}</button>}
            <button onClick={() => window.print()}>{t('Print or save as PDF')}</button>
            <button onClick={() => download(new Blob([JSON.stringify(match)], { type: 'application/json' }), `volleysis_${match.date}_${match.opponent}.json`)}>{t('Export the match data')}</button>
            {match.actions.length > 0 && <button onClick={() => download(new Blob([encode(toDataVolley(match))]), `${match.date} ${match.team} - ${match.opponent}.dvw`)}>{t('Export for DataVolley (.dvw)')}</button>}
            <ConfirmButton label={t('Delete the match')} confirmation={match.clipFiles ? t('Delete the match and its saved clips') : t('Confirm the deletion')} onConfirm={remove} />
          </div>
        </details>
      </header>
      {state === 'conflict' && (
        <p className="alert" role="alert">
          {t('This match was changed in another tab or on another device. Your latest changes here are not saved.')} <button onClick={() => location.reload()}>{t('Load the latest version')}</button>
        </p>
      )}
      <div className="layout">
        <section className="video-column">
          <VideoTabs videos={videos} current={vi} open={new Set(Object.keys(files))} onAdd={() => pick()} onManage={() => setDialog('videos')} onPick={(i) => {
            setPlaylist(null)
            pending.current = null
            show(i)
          }} />
          {url ? (
            <video ref={video} src={url} controls playsInline preload="auto" onTimeUpdate={onTime} onSeeked={() => refresh((n) => n + 1)}
              onLoadedMetadata={onLoaded}
              onError={() => setVideoAlert(t('This browser cannot play this video. Try Chrome, or convert the video to MP4 (H.264).'))} />
          ) : clip ? (
            <video key={clip.id} src={clip.url} controls playsInline autoPlay onEnded={() => playlist && goTo(playlist.i + 1)} />
          ) : (
            <div className="no-video" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
              e.preventDefault()
              receive([...e.dataTransfer.files].map((file) => ({ file })), current)
            }}>
              <p>{current ? t('Set {n}: {video}', { n: current.set, video: current.name }) : t('Open the match video, or one video per set.')}</p>
              <div className="actions">
                {toReopen.length > 0 && <button className="primary" onClick={reopen}>{toReopen.length > 1 ? t('Reopen the {n} videos', { n: toReopen.length }) : t('Reopen {name}', { name: toReopen[0].name })}</button>}
                <button className={toReopen.length ? '' : 'primary'} onClick={() => pick(current)}>{current ? t('Choose the file') : t('Choose the videos')}</button>
              </div>
              <p className="muted">{!current && t('You can select several at once.')} {t('They stay on your computer.')}</p>
              {(folder.state === 'locked' || folder.state === 'failed') && <FolderNote onChange={async () => {
                // The folder may hold a more recent version.
                if ((await matches.read(id)).version !== match.version) location.reload()
              }} />}
            </div>
          )}
          <input ref={fileInput} type="file" multiple accept="video/*,.mkv,.mov" hidden onChange={(e) => {
            const l = [...(e.target.files ?? [])].map((file) => ({ file }))
            e.target.value = ''
            receive(l, pickTarget.current)
          }} />
          {!url && clip && <p className="muted clip-note">{t('Saved clip.')} <button className="quiet" onClick={() => (toReopen.length ? reopen() : pick(current))}>{t('Open the whole video')}</button></p>}
          {videoAlert && <p className="alert" role="alert">{videoAlert}</p>}
          {playlist && (
            <div className="playlist">
              <PlaylistControls title={playlist.title} i={playlist.i} total={playlist.actions.length} goTo={goTo} />
              <div className="playlist-controls">
                {toKeep.length > 0
                  ? <button onClick={() => keep(playlist.actions)}>{t('Add to the clips')}</button>
                  : own(playlist.actions).length > 0 && <span className="muted">{t('In the clips')}</span>}
                <button className="quiet" onClick={stopPlaylist}>{t('Close')}</button>
              </div>
            </div>
          )}
          {tab === 'entry' && (
            <EntryPanel key={side} side={side} match={match} video={video} active={!!url && !editing && !dialog} videoId={current?.id ?? ''} courtSlot={courtSlot}
              set={now.set} onSet={setChosenSet} onScore={(withScore) => update((m) => ({ ...m, withScore }))} onCourt={now.onCourt} formation={now.formation} onLineup={() => setDialog('lineup')} onRecord={record} onUndo={undo} onStart={stopPlaylist} />
          )}
        </section>
        <section className="data-column">
          {tab === 'entry' && <div ref={setCourtSlot} />}
          {tab === 'entry' && <ActionList key={side} side={side} match={match} video={video} videoIndex={vi} update={update} latest={latest} goTo={(a) => {
            setPlaylist(null)
            seek(a)
          }} />}
          {tab === 'stats' && side === 'us' && <Statistics players={match.players} actions={match.actions} sets={sets} rallies={points} side="us" onPlay={play} />}
          {tab === 'stats' && side === 'them' && <OpponentAnalysis players={match.opponentPlayers} actions={match.actions} sets={sets} rallies={points} onPlay={play} />}
          {tab === 'clips' && <Clips key={side} side={side} match={match} fileOf={(a) => files[match.videos[a.video ?? 0]?.id]} update={update} save={save} onPlay={play} />}
        </section>
      </div>
      {dialog === 'videos' && <VideoManager match={match} update={update} onClose={() => setDialog(null)} />}
      {dialog === 'lineup' && <LineupDialog side={side} match={match} set={now.set} onClose={() => setDialog(null)} onSubmit={(lineup, start) => {
        update((m) => {
          const { [now.set]: _, ...others } = m.rotations ?? {}
          return {
            ...m,
            ...(lineup && { lineups: { ...m.lineups, [now.set]: lineup } }),
            ...(start !== undefined && { rotations: start ? { ...others, [now.set]: start } : others }),
          }
        })
        setDialog(null)
      }} />}
      {editing && <MatchForm title={t('Edit the match')} match={match} onClose={() => setEditing(false)} onSubmit={({ team, opponent, date, players, lineups, rotations, results, settings }) => {
        update((x) => ({ ...x, team, opponent, date, players, lineups, rotations, results, settings }))
        setEditing(false)
      }} />}
    </main>
  )
}
