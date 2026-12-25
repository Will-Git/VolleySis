import { useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { fileSize } from '../lib/format.ts'
import { placeVideo, removeVideo, type Match, type Video } from '../lib/model.ts'
import { Dialog } from './Dialog.tsx'

/** Switches between the videos of the match. */
export function VideoTabs({ videos, current, open, onPick, onAdd, onManage }: {
  videos: Video[]
  current: number
  open: Set<string>
  onPick: (i: number) => void
  onAdd: () => void
  onManage: () => void
}) {
  if (!videos.length) return null
  return (
    <div className="video-tabs">
      <div className="tabs" role="group" aria-label={t('Match video')}>
        {videos.map((v, i) => (
          <button key={v.id} aria-pressed={i === current} title={v.name} className={open.has(v.id) ? '' : 'closed'} onClick={() => onPick(i)}>
            {videos.length === 1 ? <span className="video-name">{v.name}</span> : t('Set {n}', { n: v.set })}
          </button>
        ))}
      </div>
      <button className="quiet" onClick={onAdd}>{t('+ Video')}</button>
      <button className="quiet" onClick={onManage}>{t('Manage')}</button>
    </div>
  )
}

export function VideoManager({ match, update, onClose }: { match: Match; update: (f: (m: Match) => Match) => void; onClose: () => void }) {
  return (
    <Dialog title={t('Match videos')} onClose={onClose}>
      <p className="muted">{t('Give the set filmed at the start of each video. The actions already recorded on the video follow.')}</p>
      <ul className="videos">
        {match.videos.map((v, i) => {
          const own = match.actions.filter((a) => (a.video ?? 0) === i)
          const elsewhere = match.actions.filter((a) => a.set === v.set && (a.video ?? 0) !== i)
          return (
            <li key={v.id}>
              <label>{t('Set number')} <select aria-label={t('Set of {video}', { video: v.name })} value={v.set} onChange={(e) => update((m) => placeVideo(m, v.id, Number(e.target.value)))}>
                {Array.from({ length: Math.max(match.settings.maxSets, v.set) }, (_, k) => <option key={k}>{k + 1}</option>)}
              </select></label>
              <span className="name"><b>{v.name}</b><span className="muted">{fileSize(v.size)}, {tn(own.length, '{n} action', '{n} actions')}</span></span>
              {elsewhere.length > 0 && (
                <button onClick={() => update((m) => ({ ...m, actions: m.actions.map((a) => (a.set === v.set ? { ...a, video: i || undefined } : a)) }))}>
                  {tn(elsewhere.length, 'Attach {n} action of set {set}', 'Attach {n} actions of set {set}', { set: v.set })}
                </button>
              )}
              <button className="quiet" disabled={own.length > 0} title={own.length ? t('Actions are recorded on this video') : ''} onClick={() => update((m) => removeVideo(m, v.id))}>{t('Remove')}</button>
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}

export function LineupDialog({ match, set, initial, onSubmit, onClose }: {
  match: Match
  set: number
  initial: string[] | null
  onSubmit: (l: string[]) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState(() => new Set(initial))
  const toggle = (id: string) => setChosen((c) => {
    const s = new Set(c)
    if (!s.delete(id)) s.add(id)
    return s
  })
  return (
    <Dialog title={t('Who starts set {n}?', { n: set })} onClose={onClose}>
      <p className="muted">{t('Choose the players on the court, libero included. The others become substitutes: they leave the entry list, and come in with a substitution. The next sets reuse this lineup until you change it.')}</p>
      <div className="jerseys">
        {match.players.map((p) => <button key={p.id} aria-pressed={chosen.has(p.id)} onClick={() => toggle(p.id)}><b>{p.number}</b><span>{p.name}</span></button>)}
      </div>
      <div className="actions">
        <button className="primary" disabled={!chosen.size} onClick={() => onSubmit(match.players.filter((p) => chosen.has(p.id)).map((p) => p.id))}>{t('Confirm')} ({chosen.size})</button>
      </div>
    </Dialog>
  )
}
