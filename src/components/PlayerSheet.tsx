import { useState } from 'react'
import { t, tn } from '../i18n/index.ts'
import { SKILLS, type Action, type Player, type Score } from '../lib/model.ts'
import { groupBy, indicator, indicatorTitle, statistics, withResult } from '../lib/stats.ts'
import { level, symbol } from './ResultBadge.tsx'
import { SetPicker } from './Statistics.tsx'

/** The statistics of a single player, skill by skill, readable on a phone. */
export function PlayerSheet({ player, actions, sets }: { player: Player; actions: Action[]; sets: Score[] }) {
  const [set, setSet] = useState(0)
  const line = statistics([player], set ? actions.filter((a) => a.set === set) : actions, 'us').lines[0]
  const zones = line ? groupBy(line.skills.setting, (a) => a.zone ?? null) : []
  return (
    <div className="player-sheet">
      <SetPicker sets={sets} set={set} onPick={setSet} />
      {!line && <p className="empty">{t('No action recorded in this set.')}</p>}
      <ul>
        {line && SKILLS.filter((s) => line.skills[s.id].length).map((s) => {
          const list = line.skills[s.id]
          const i = indicator(s.id, list)
          return (
            <li key={s.id}>
              <h3>{t(s.label)} <span className="muted">{tn(list.length, '{n} action', '{n} actions')}</span></h3>
              <p className={`indicator ${i.verdict}`}><b>{i.text}</b> <span className="muted">{t(indicatorTitle(s.id))}</span></p>
              <ul className="breakdown">
                {s.results.map((r) => ({ r, n: withResult(list, r.code).length })).filter((x) => x.n).map(({ r, n }) => (
                  <li key={r.code}><span className={`cell ${level(r.code)}`} title={symbol(r.code)}>{n}</span> {t(r.label)}</li>
                ))}
              </ul>
              {s.id === 'setting' && zones.length > 0 && (
                <p className="muted">{t('Zones played: {zones}', { zones: zones.map((z) => `${z.key} (${z.actions.length})`).join(', ') })}</p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
