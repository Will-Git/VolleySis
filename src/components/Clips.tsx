import { useEffect, useRef, useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { cut } from '../lib/cutter.ts'
import { download } from '../lib/download.ts'
import { caption, clipFileName, clock, describe, fileSize } from '../lib/format.ts'
import { chrono, clipRange, isClipSaved, type Action, type Match, type Side } from '../lib/model.ts'
import { clipFiles, library } from '../lib/storage.ts'
import { useFolder } from './Folder.tsx'
import type { Play } from './Statistics.tsx'

/** Runs a long, cancellable job showing its progress. The job returns the text shown at the end. */
type RunJob = (f: (signal: AbortSignal, advance: (text: string, fraction: number) => void) => Promise<string>) => Promise<void>

export function Clips({ side, match, fileOf, update, save, onPlay }: {
  /** Team analysed: each one has its own clips. */
  side: Side
  match: Match
  /** Open video on which an action was recorded. */
  fileOf: (a: Action) => File | undefined
  update: (f: (m: Match) => Match) => void
  save: () => Promise<void>
  onPlay: Play
}) {
  const [job, setJob] = useState<{ text: string; fraction: number } | null>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const abort = useRef<AbortController>(null)
  const clips = chrono(match.actions.filter((a) => a.clip && a.side === side))
  const folder = useFolder()
  const withFolder = folder.state !== 'unsupported'
  const isSaved = (a: Action) => folder.state === 'open' && isClipSaved(a, match)
  const toSave = clips.filter((a) => !isSaved(a))
  /** Sets whose video is needed: a saved clip does without it. */
  const missing = [...new Set(toSave.filter((a) => !fileOf(a)).map((a) => a.video ?? 0))]
  const ready = !missing.length
  const duration = (key: 'before' | 'after', label: string) => (
    <label>{label} <select value={match.settings[key]} onChange={(e) => update((m) => ({ ...m, settings: { ...m.settings, [key]: Number(e.target.value) } }))}>
      {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 15, match.settings[key]])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} s</option>)}
    </select></label>
  )
  useEffect(() => () => abort.current?.abort(), [])

  const run: RunJob = async (f) => {
    const c = (abort.current = new AbortController())
    setError('')
    setDone('')
    setJob({ text: t('Preparing'), fraction: 0 })
    try {
      setDone(await f(c.signal, (text, fraction) => setJob({ text, fraction })))
    } catch (e) {
      if (!c.signal.aborted) setError(t((e as Error).message || 'Cutting the clips failed.'))
    } finally {
      setJob(null)
    }
  }
  const passage = async (a: Action) => {
    const file = fileOf(a)
    const saved = !file && isSaved(a) ? match.clipFiles![a.id] : null
    const clip = saved && (await clipFiles.read(match.id, saved.name))
    if (saved && !clip) throw new Error(t('The file of this clip is no longer in the folder.'))
    if (clip) return { file: clip, start: 0, end: saved.end - saved.start }
    if (!file) throw new Error(t('Open the video of set {n} to cut its clips.', { n: match.videos[a.video ?? 0]?.set ?? a.set }))
    return { file, ...clipRange(a, match.settings) }
  }
  const cutOne = async (a: Action, signal: AbortSignal, onProgress: (x: number) => void) => cut([await passage(a)], { signal, onProgress })

  const saveAll = async () => {
    // The browser only shows these requests right after the click.
    try {
      if (folder.state !== 'open' && !(await (folder.state === 'none' ? library.choose() : library.unlock()))) return
    } catch (e) {
      return setError(t((e as Error).message))
    }
    await run(async (signal, advance) => {
      const names = new Set(Object.values(match.clipFiles ?? {}).map((f) => f.name))
      const list = clips.filter((a) => !isClipSaved(a, match))
      for (const [i, a] of list.entries()) {
        const b = await cutOne(a, signal, (x) => advance(t('Clip {i} of {total}', { i: i + 1, total: list.length }), (i + x) / list.length))
        const old = match.clipFiles?.[a.id]?.name
        if (old) names.delete(old)
        const base = clipFileName(a, match)
        let name = `${base}.mp4`
        for (let n = 2; names.has(name); n++) name = `${base}-${n}.mp4`
        names.add(name)
        await clipFiles.save(match, name, b)
        if (old && old !== name) await clipFiles.remove(match, old)
        const { start, end } = clipRange(a, match.settings)
        update((m) => ({ ...m, clipFiles: { ...m.clipFiles, [a.id]: { name, start, end } } }))
      }
      await save()
      return tn(list.length, '{n} clip saved in the folder of the match.', '{n} clips saved in the folder of the match.')
    })
  }

  const montage = () => run(async (signal, advance) => {
    const b = await cut(await Promise.all(clips.map(passage)), { signal, onProgress: (x) => advance(t('Joining the clips'), x) })
    download(b, `${match.date}_${match.team}_${match.opponent}_${t('clips')}_${side === 'us' ? match.team : match.opponent}.mp4`)
    return t('The montage is ready ({size}).', { size: fileSize(b.size) })
  })
  const separate = () => run(async (signal, advance) => {
    for (const [i, a] of clips.entries()) {
      const b = await cutOne(a, signal, (x) => advance(t('Clip {i} of {total}', { i: i + 1, total: clips.length }), (i + x) / clips.length))
      download(b, `${clipFileName(a, match)}.mp4`)
    }
    return tn(clips.length, '{n} clip in your downloads.', '{n} clips in your downloads.')
  })
  const drop = (id: string) =>
    update((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, clip: false } : a)) }))

  return (
    <div className="clips">
      <div className="bar"><h2>{t('Chosen clips')}</h2><div className="durations">{duration('before', t('Before the action'))}{duration('after', t('After'))}</div></div>
      {clips.length === 0 ? (
        <p className="empty">{t('No clip yet. Mark an action with ☆ while recording, or click a figure in the statistics, then “Add to the clips”.')}</p>
      ) : (
        <>
          <ol className="list">
            {clips.map((a) => (
              <li key={a.id}><div className="row">
                <button className="open" onClick={() => onPlay([a], caption(a, match))}>
                  <span className="time">{clock(a.t)}</span>
                  <span className="what">{caption(a, match)}</span>
                  <span className="score">{isSaved(a) && <small className="saved">{t('saved')}</small>} <small>{t('Set {n}', { n: a.set })}</small></span>
                </button>
                <button className="quiet" aria-label={t('Remove {action} at {time}', { action: describe(a), time: clock(a.t) })} onClick={() => drop(a.id)}>{t('Remove')}</button>
              </div></li>
            ))}
          </ol>
          <div className="actions">
            {withFolder && <button className="primary" disabled={!ready || !!job || !toSave.length} onClick={saveAll}>{toSave.length ? tn(toSave.length, 'Save {n} clip in the folder', 'Save {n} clips in the folder') : t('All the clips are saved')}</button>}
            <button disabled={!ready || !!job} onClick={montage}>{t('Download as a single montage')}</button>
            {!withFolder && <button disabled={!ready || !!job} onClick={separate}>{t('Download one file per action')}</button>}
          </div>
          {!ready && <p className="muted">{match.videos.length > 1
            ? t('To cut the clips, open the videos of these sets: {sets}.', { sets: missing.map((i) => match.videos[i]?.set).join(', ') })
            : t('Open the match video to cut the clips.')}</p>}
        </>
      )}
      {job && (
        <div className="job" role="status">
          <span>{job.text}, {Math.round(job.fraction * 100)} %</span>
          <progress value={job.fraction} />
          <button onClick={() => abort.current?.abort()}>{t('Cancel')}</button>
        </div>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      {done && <p role="status">{done}</p>}
    </div>
  )
}
