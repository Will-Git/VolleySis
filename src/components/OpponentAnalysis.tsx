import { useMemo, useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { pathOf, playerName } from '../lib/format.ts'
import { STYLES, styleLabel, type Action, type Player, type Score } from '../lib/model.ts'
import type { Rally } from '../lib/rotation.ts'
import { endZone, groupBy, indicator, startZone, withResult } from '../lib/stats.ts'
import { ActionArrows, Court, outcome, useRotation } from './Court.tsx'
import { FitToSpace } from './FitToSpace.tsx'
import { Rotations } from './Rotations.tsx'
import { SetPicker, Statistics, type Play } from './Statistics.tsx'

type View = 'attack' | 'serve' | 'sheet' | 'rotations'
interface Props {
  players: Player[]
  actions: Action[]
  sets: Score[]
  /** Adds the view of the rotations. */
  rallies?: Rally[]
  onPlay?: Play
  isPlayable?: (a: Action) => boolean
}

/** What the opponent does, where and how. */
export function OpponentAnalysis({ rallies, ...props }: Props) {
  const [view, setView] = useState<View>('attack')
  const [set, setSet] = useState(0)
  const views: [View, string][] = [['attack', t('Attacks')], ['serve', t('Serves')], ['sheet', t('Stat sheet')], ...(rallies ? [['rotations', t('Rotations')] as [View, string]] : [])]
  return (
    <div className="stats">
      <div className="tabs" role="group" aria-label={t('Choose the analysis')}>
        {views.map(([v, label]) => (
          <button key={v} aria-pressed={view === v} onClick={() => setView(v)}>{label}</button>
        ))}
      </div>
      {view === 'rotations' && rallies ? <>
        <div className="toolbar"><SetPicker sets={props.sets} set={set} onPick={setSet} /></div>
        <Rotations side="them" rallies={set ? rallies.filter((r) => r.set === set) : rallies} onPlay={props.onPlay} />
      </> : view === 'sheet' ? <Statistics side="them" {...props} /> : <Paths key={view} type={view as 'attack' | 'serve'} {...props} />}
    </div>
  )
}

const percent = (n: number, total: number) => (total ? `${Math.round((n / total) * 100)} %` : '')
/** Key of the actions without a player number. */
const UNKNOWN = '?'

function Paths({ type, players, actions, sets, onPlay, isPlayable = () => true }: Props & { type: 'attack' | 'serve' }) {
  const [set, setSet] = useState(0)
  const [playerId, setPlayerId] = useState('')
  const [zone, setZone] = useState(0)
  const [style, setStyle] = useState('')
  const [issue, setIssue] = useState('')
  const { rotation, rotate } = useRotation()

  const nameOf = (id: string) => playerName(players.find((p) => p.id === id)) || t('No number')
  const all = useMemo(() => actions.filter((a) => a.side === 'them' && a.type === type), [actions, type])
  const inSet = set ? all.filter((a) => a.set === set) : all
  const filtered = inSet.filter(
    (a) =>
      (!playerId || (a.playerId ?? UNKNOWN) === playerId) &&
      (!zone || startZone(a) === zone) &&
      (!style || a.style === style) &&
      (!issue || outcome(a) === issue),
  )
  const link = (list: Action[], title: string, text: string | number) => {
    const l = list.filter(isPlayable)
    return onPlay && l.length ? <button className="figure" title={tn(l.length, 'Watch {n} passage', 'Watch {n} passages')} onClick={() => onPlay(l, title)}>{text}</button> : text
  }
  const ends = new Map(groupBy(filtered, endZone).map((r) => [r.key, r.actions.length]))
  const drawn = filtered.filter((a) => a.from && a.to)
  const most = Math.max(1, ...[1, 2, 3, 4, 5, 6].map((z) => ends.get(z) ?? 0))
  const byPlayer = groupBy(inSet, (a) => a.playerId ?? UNKNOWN)
  const byPath = groupBy(filtered, pathOf)
  const byStyle = groupBy(filtered, (a) => a.style ?? null)
  const theirs = (id: string, what: string) => `${t('Opp.')} ${nameOf(id)}, ${what.toLowerCase()}`

  if (!all.length)
    return <p className="empty">{type === 'attack' ? t('No opponent attack yet.') : t('No opponent serve yet.')} {t('While recording, switch to the opponent, then click where the ball starts and ends on the court.')}</p>

  return (
    <>
      <div className="filters">
        <SetPicker sets={sets} set={set} onPick={setSet} />
        <label>{t('Player')}<select value={playerId} onChange={(e) => setPlayerId(e.target.value)}><option value="">{t('All')}</option>{byPlayer.map((r) => <option key={r.key} value={r.key}>{nameOf(r.key)}</option>)}</select></label>
        <label>{t('From')}<select value={zone} onChange={(e) => setZone(Number(e.target.value))}><option value={0}>{t('All zones')}</option>{(type === 'attack' ? [4, 3, 2, 5, 6, 1] : [5, 6, 1]).map((z) => <option key={z} value={z}>{t('Zone {n}', { n: z })}</option>)}</select></label>
        <label>{t('Type')}<select value={style} onChange={(e) => setStyle(e.target.value)}><option value="">{t('All')}</option>{STYLES[type]!.map((s) => <option key={s.id} value={s.id}>{t(s.label)}</option>)}</select></label>
        <label>{t('Outcome')}<select value={issue} onChange={(e) => setIssue(e.target.value)}><option value="">{t('All')}</option><option value="won">{t('Points')}</option><option value="in-play">{t('In play')}</option><option value="lost">{t('Errors')}</option></select></label>
        <button onClick={rotate}>{t('Rotate the court')}</button>
      </div>
      <div className="map">
        <div className="map-court">
          <Court rotation={rotation} label={type === 'attack' ? t('Opponent attacks on the court') : t('Opponent serves on the court')} zones={{
            side: 'us',
            text: (z) => (ends.has(z) ? percent(ends.get(z)!, drawn.length) : ''),
            intensity: (z) => ((ends.get(z) ?? 0) / most) * 0.28,
          }}>
            <ActionArrows actions={drawn} onOpen={onPlay && ((a) => isPlayable(a) && onPlay([a], theirs(a.playerId ?? UNKNOWN, type === 'attack' ? t('Attack') : t('Serve'))))} />
          </Court>
          <ul className="legend">
            <li><svg viewBox="0 0 30 8"><path className="won" d="M0 4H30" /></svg>{t('Point')}</li>
            <li><svg viewBox="0 0 30 8"><path className="in-play" d="M0 4H30" /></svg>{t('In play')}</li>
            <li><svg viewBox="0 0 30 8"><path className="lost" d="M0 4H30" /></svg>{t('Error')}</li>
          </ul>
          <p className="muted">{t('Percentages: where the ball lands on our side.')}{drawn.length < filtered.length && ` ${t('{n} without a path.', { n: filtered.length - drawn.length })}`}</p>
        </div>
        <FitToSpace><div className="tables">
          <table>
            <thead><tr>{[t('Player'), t('Total'), t('Points'), t('Errors'), t('Eff.'), t('Favourite path')].map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
            <tbody>
              {byPlayer.map(({ key, actions: l }) => {
                const favourite = groupBy(l, pathOf)[0]
                const [won, lost] = [withResult(l, '++'), withResult(l, '-')]
                return (
                  <tr key={key} className={playerId === key ? 'chosen' : ''}>
                    <th scope="row"><button className="figure" aria-pressed={playerId === key} title={t('Filter the court')} onClick={() => setPlayerId(playerId === key ? '' : key)}>{nameOf(key)}</button></th>
                    <td>{link(l, theirs(key, type === 'attack' ? t('Attacks') : t('Serves')), l.length)}</td>
                    <td>{link(won, theirs(key, t('Points')), won.length || '')}</td>
                    <td>{link(lost, theirs(key, t('Errors')), lost.length || '')}</td>
                    <td>{indicator(l).text}</td>
                    <td>{favourite && link(favourite.actions, theirs(key, favourite.key), `${favourite.key} (${percent(favourite.actions.length, l.length)})`)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <table>
            <thead><tr>{[t('Path'), t('Total'), t('Proportion'), t('Points')].map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
            <tbody>
              {byPath.slice(0, 8).map(({ key, actions: l }) => (
                <tr key={key}><th scope="row">{key}</th><td>{link(l, `${t('Path')} ${key}`, l.length)}</td><td>{percent(l.length, drawn.length)}</td><td>{withResult(l, '++').length || ''}</td></tr>
              ))}
            </tbody>
          </table>
          {byStyle.length > 0 && (
            <table>
              <thead><tr>{[t('Type'), t('Total'), t('Proportion'), t('Points')].map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
              <tbody>
                {byStyle.map(({ key, actions: l }) => (
                  <tr key={key}><th scope="row">{t(styleLabel(key))}</th><td>{link(l, t(styleLabel(key)), l.length)}</td><td>{percent(l.length, filtered.length)}</td><td>{withResult(l, '++').length || ''}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div></FitToSpace>
      </div>
    </>
  )
}
