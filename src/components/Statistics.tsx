import { useCallback, useMemo, useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { playerName } from '../lib/format.ts'
import { POSITIONS, SKILLS, scoreText, type Action, type Player, type Score, type Side, type Skill, type SkillDef } from '../lib/model.ts'
import type { Rally } from '../lib/rotation.ts'
import { groupBy, indicator, statistics, withResult, type StatLine } from '../lib/stats.ts'
import { Court } from './Court.tsx'
import { FitToSpace, watchNarrow } from './FitToSpace.tsx'
import { level, symbol } from './ResultBadge.tsx'
import { Rotations } from './Rotations.tsx'

export type Play = (actions: Action[], title: string) => void

export function SetPicker({ sets, set, onPick }: { sets: Score[]; set: number; onPick: (s: number) => void }) {
  return (
    <div className="tabs" role="group" aria-label={t('Choose a set')}>
      <button aria-pressed={set === 0} onClick={() => onPick(0)}>{t('Match')}</button>
      {sets.map((s) => (
        <button key={s.set} aria-pressed={set === s.set} onClick={() => onPick(s.set)}>{t('Set {n}', { n: s.set })}{scoreText(s) && <> <b>{scoreText(s)}</b></>}</button>
      ))}
    </div>
  )
}

/** Stat sheet of a team, modelled on the club's sheet. */
export function Statistics({ side, players, actions, sets, rallies, onPlay, isPlayable = () => true }: {
  side: Side
  players: Player[]
  actions: Action[]
  sets: Score[]
  /** Adds the view of the rotations. */
  rallies?: Rally[]
  /** Missing: statistics only, nothing can be clicked. */
  onPlay?: Play
  /** Keeps the actions that have a video to show. */
  isPlayable?: (a: Action) => boolean
}) {
  const [set, setSet] = useState(0)
  const [view, setView] = useState<'players' | 'sets' | 'distribution' | 'rotations'>('players')
  const [narrow, setNarrow] = useState(false)
  const [skill, setSkill] = useState<Skill>('attack')
  const watch = useCallback((el: HTMLElement | null) => watchNarrow(el, setNarrow), [])
  // One skill at a time on a small screen: the table always fits the width.
  const skills = narrow ? SKILLS.filter((s) => s.id === skill) : SKILLS
  const kept = useMemo(() => (set ? actions.filter((a) => a.set === set) : actions), [actions, set])
  const { lines, total } = useMemo(() => statistics(players, kept, side), [players, kept, side])
  const bySet = useMemo(
    () => sets.map((s) => ({ s, line: statistics([], actions.filter((a) => a.set === s.set), side).total })),
    [sets, actions, side],
  )
  const sent = total.skills.setting.filter((a) => a.zone)

  const link = (list: Action[], text: string | number, title: string) => {
    const playable = list.filter(isPlayable)
    if (!onPlay || !playable.length) return text
    const hint = tn(playable.length, 'Watch {n} passage', 'Watch {n} passages')
    return <button className="figure" title={hint} aria-label={`${text}, ${title}, ${hint}`} onClick={() => onPlay(playable, title)}>{text}</button>
  }
  const cells = (l: StatLine, who: string) =>
    skills.flatMap((s) => {
      const list = l.skills[s.id]
      const i = indicator(list)
      return [
        ...s.results.map((r, k) => {
          const x = withResult(list, r.code)
          return (
            <td key={s.id + r.code} className={k ? '' : 'group-start'}>
              {x.length > 0 && <span className={`cell ${level(r.code)}`}>{link(x, x.length, `${who}, ${t('{skill}: {result}', { skill: t(s.label), result: t(r.label) }).toLowerCase()}`)}</span>}
            </td>
          )
        }),
        <td key={s.id} className={`indicator ${i.verdict}`}>{i.text && <>{link(list, i.text, `${who}, ${t(s.label).toLowerCase()}`)}<small>{list.length}</small></>}</td>,
      ]
    })
  const headings = (s: SkillDef) => [
    ...s.results.map((r, k) => <th key={s.id + r.code} scope="col" title={t(r.label)} className={k ? '' : 'group-start'}>{symbol(r.code)}</th>),
    <th key={s.id} scope="col" className="indicator">{t('Eff.')}</th>,
  ]
  const columns = 1 + skills.reduce((n, s) => n + s.results.length + 1, 0)
  const groups = [...POSITIONS, null]
    .map((p) => ({ p, list: lines.filter((x) => (POSITIONS.find((y) => y.id === x.player!.position) ?? null) === p) }))
    .filter((x) => x.list.length)

  if (!actions.some((a) => a.side === side))
    return <p className="empty">{side === 'us' ? t('Your team’s statistics will appear with the first recorded action.') : t('No opponent action is recorded.')}</p>

  const head = (
    <thead>
      <tr><th rowSpan={2} scope="col">{side === 'us' ? t('Player') : t('Opponent')}</th>{skills.map((s) => <th key={s.id} colSpan={s.results.length + 1} scope="colgroup" className="group-start">{t(s.label)}</th>)}</tr>
      <tr>{skills.flatMap(headings)}</tr>
    </thead>
  )
  const views = [
    ['players', t('Players')],
    ...(bySet.length > 1 ? [['sets', t('Set by set')]] : []),
    ...(sent.length ? [['distribution', t('Distribution')]] : []),
    ...(rallies ? [['rotations', t('Rotations')]] : []),
  ] as [typeof view, string][]
  const visible = views.some(([v]) => v === view) ? view : 'players'
  /** Views hidden on screen are still printed. */
  const className = (v: typeof view) => `view ${visible === v ? '' : 'hidden'}`

  return (
    <div className="stats" ref={watch}>
      <div className="toolbar">
        <div className="tabs" role="group" aria-label={t('Choose the view')}>
          {views.map(([v, label]) => <button key={v} aria-pressed={visible === v} onClick={() => setView(v)}>{label}</button>)}
        </div>
        {visible !== 'sets' && <SetPicker sets={sets} set={set} onPick={setSet} />}
        {narrow && (visible === 'players' || visible === 'sets') && (
          <select aria-label={t('Skill')} value={skill} onChange={(e) => setSkill(e.target.value as Skill)}>{SKILLS.map((s) => <option key={s.id} value={s.id}>{t(s.label)}</option>)}</select>
        )}
        <HowToRead />
      </div>

      <section className={className('players')}>
        <FitToSpace>
          <table className="sheet">
            {head}
            {groups.map(({ p, list }) => (
              <tbody key={p?.id ?? ''}>
                {(p || groups.length > 1) && <tr className="position"><th colSpan={columns} scope="colgroup"><span>{p ? t(list.length > 1 ? p.plural : p.label) : t('No position')}</span></th></tr>}
                {list.map((x) => <tr key={x.player!.id}><th scope="row">{playerName(x.player)}</th>{cells(x, playerName(x.player))}</tr>)}
              </tbody>
            ))}
            <tfoot><tr><th scope="row">{t('Team')}</th>{cells(total, t('Team'))}</tr></tfoot>
          </table>
        </FitToSpace>
      </section>

      {bySet.length > 1 && (
        <section className={className('sets')}>
          <h3 className="print-only">{t('Set by set')}</h3>
          <FitToSpace>
            <table className="sheet">
              {head}
              <tbody>{bySet.map(({ s, line }) => <tr key={s.set}><th scope="row">{t('Set {n}', { n: s.set })}</th>{cells(line, t('Set {n}', { n: s.set }))}</tr>)}</tbody>
            </table>
          </FitToSpace>
        </section>
      )}

      {sent.length > 0 && (
        <section className={className('distribution')}>
          <h3 className="print-only">{t('Distribution')}</h3>
          <FitToSpace>
            <div className="distribution">
              <div>
                <p className="muted">{tn(sent.length, '{n} set with a zone.', '{n} sets with a zone.')}</p>
                <dl>
                  {([[t('Front (4, 3, 2)'), [4, 3, 2]], [t('Back (5, 6, 1)'), [5, 6, 1]]] as const).map(([title, zones]) => {
                    const n = sent.filter((a) => (zones as readonly number[]).includes(a.zone!)).length
                    return <div key={title}><dt>{title}</dt><dd>{Math.round((n / sent.length) * 100)} %</dd></div>
                  })}
                </dl>
              </div>
              <ZoneMap actions={sent} />
            </div>
          </FitToSpace>
        </section>
      )}

      {rallies && (
        <section className={`${className('rotations')} ${rallies.some((r) => r.formation[side]) ? '' : 'no-print'}`}>
          <h3 className="print-only">{t('Rotations')}</h3>
          <Rotations side={side} rallies={set ? rallies.filter((r) => r.set === set) : rallies} onPlay={onPlay} />
        </section>
      )}
    </div>
  )
}

function ZoneMap({ actions }: { actions: Action[] }) {
  const n = new Map(groupBy(actions, (a) => a.zone ?? null).map((r) => [r.key, r.actions.length]))
  const max = Math.max(...n.values())
  return (
    <div className="half-court">
      <Court label={t('Share of sets by zone')} zones={{
        side: 'us',
        text: (z) => (n.has(z) ? `${Math.round((n.get(z)! / actions.length) * 100)} %` : ''),
        intensity: (z) => ((n.get(z) ?? 0) / max) * 0.9,
      }} />
    </div>
  )
}

const HowToRead = () => (
  <details className="menu help">
    <summary>{t('How to read this')}</summary>
    <div>
      <dl className="glossary">
        {SKILLS.map((s) => <div key={s.id}><dt>{t(s.label)}</dt><dd>{s.results.map((r) => `${symbol(r.code)} ${t(r.label).toLowerCase()}`).join(', ')}</dd></div>)}
        <div><dt>{t('Efficiency (Eff.)')}</dt><dd>{t('(Good − failed) ÷ (good + failed). + and ++ are good, the 0 does not count. Above 0 %: more good actions than failed ones.')}</dd></div>
        <div><dt>{t('Set')}</dt><dd>{t('B: bump set, H: hand set.')}</dd></div>
      </dl>
      <p>{t('The small figure is the number of actions. Underlined in yellow: +50 % or more. In red: below 0 %.')}</p>
    </div>
  </details>
)
