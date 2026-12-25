import { useState } from 'react'
import { t } from '../i18n/index.ts'
import { playerName } from '../lib/format.ts'
import { lineupFor, type Match, type Player, type SetStart, type Side } from '../lib/model.ts'
import { firstServer, setterOf } from '../lib/rotation.ts'
import { Dialog } from './Dialog.tsx'

/** Positions as a team sees them, facing the net. */
const POSITIONS_ON_COURT = [4, 3, 2, 5, 6, 1]
const EMPTY: (string | null)[] = [null, null, null, null, null, null]

/** Players of a set and, if wanted, the starting positions of both teams. */
export function LineupDialog({ match, set, onSubmit, onClose }: {
  match: Match
  set: number
  onSubmit: (lineup: string[], start: SetStart | null) => void
  onClose: () => void
}) {
  const known = match.rotations?.[set]
  // A new set starts from the previous one: turning it is quicker than placing everyone again.
  const previous = Array.from({ length: set - 1 }, (_, i) => match.rotations?.[set - 1 - i]).find(Boolean)
  const base = known ?? previous
  const [follow, setFollow] = useState(() => !!base || !match.lineups?.[set])
  const [six, setSix] = useState(() => (base?.us ?? EMPTY) as (string | null)[])
  /** On the court without a position: the libero, and everyone when rotations are not followed. */
  const [others, setOthers] = useState(() => (lineupFor(match, set) ?? []).filter((id) => !base?.us?.includes(id)))
  const [chosenSetter, setChosenSetter] = useState(base?.setter)
  const [server, setServer] = useState<Side>(() => firstServer(match, set))
  const [them, setThem] = useState(base?.them)

  const isLibero = (p: Player) => p.position === 'libero'
  const chosen = match.players.filter((p) => six.includes(p.id) || others.includes(p.id))
  const placed = six.filter((id) => id !== null)
  const complete = placed.length === 6
  const setter = complete ? setterOf(match, { us: placed, setter: chosenSetter }) : null

  const choose = (p: Player) => {
    const free = six.indexOf(null)
    if (six.includes(p.id)) setSix(six.map((id) => (id === p.id ? null : id)))
    else if (follow && !isLibero(p) && free >= 0) {
      setSix(six.with(free, p.id))
      setOthers(others.filter((id) => id !== p.id))
    } else setOthers(others.includes(p.id) ? others.filter((id) => id !== p.id) : [...others, p.id])
  }
  const changeFollow = (x: boolean) => {
    setFollow(x)
    if (x) return
    setOthers(chosen.map((p) => p.id))
    setSix(EMPTY)
  }
  const submit = () => {
    const start = { server, ...(complete && { us: placed, ...(setter && setter === chosenSetter && { setter }) }), ...(them && { them }) }
    onSubmit(chosen.map((p) => p.id), follow && (complete || them) ? start : null)
  }

  return (
    <Dialog title={t('Who starts set {n}?', { n: set })} onClose={onClose} wide>
      <p className="muted">
        {follow
          ? t('Click our six players from position 1 to position 6, then the libero. The others become substitutes.')
          : t('Choose the players on the court, libero included. The others become substitutes: they leave the entry list, and come in with a substitution. The next sets reuse this lineup until you change it.')}
      </p>
      <div className="jerseys">
        {match.players.map((p) => (
          <button key={p.id} aria-pressed={six.includes(p.id) || others.includes(p.id)} onClick={() => choose(p)}><b>{p.number}</b><span>{p.name}</span></button>
        ))}
      </div>
      <label className="switch"><input type="checkbox" checked={follow} onChange={(e) => changeFollow(e.target.checked)} /> {t('Follow the rotations')}</label>
      {follow && (
        <div className="starting">
          <section>
            <h3>{match.team}</h3>
            <div className="positions">
              {POSITIONS_ON_COURT.map((n) => {
                const p = match.players.find((x) => x.id === six[n - 1])
                return (
                  <button key={n} className={p && p.id === setter ? 'setter' : ''} disabled={!p} aria-label={t('Position {n}: {player}', { n, player: playerName(p) || t('nobody') })}
                    title={t('Remove')} onClick={() => p && choose(p)}>
                    <small>{n}</small><b>{p?.number ?? ''}</b>
                  </button>
                )
              })}
            </div>
            <div className="bar">
              <button disabled={!complete} onClick={() => setSix([...six.slice(1), six[0]])}>{t('Turn by one position')}</button>
              {complete && (
                <label>{t('Setter')} <select value={setter ?? ''} onChange={(e) => setChosenSetter(e.target.value)}>
                  {!setter && <option value="">?</option>}
                  {placed.map((id) => <option key={id} value={id}>{playerName(match.players.find((p) => p.id === id))}</option>)}
                </select></label>
              )}
            </div>
          </section>
          <section>
            <h3>{match.opponent}</h3>
            <div className="positions">
              {POSITIONS_ON_COURT.map((n) => (
                <button key={n} aria-pressed={them === n} className={them === n ? 'setter' : ''} aria-label={t('Opposing setter in position {n}', { n })} onClick={() => setThem(them === n ? undefined : n)}>
                  <small>{n}</small><b>{them === n ? t('S') : ''}</b>
                </button>
              ))}
            </div>
            <p className="muted">{t('Click the position of their setter.')}</p>
          </section>
          <div className="first-serve">
            <span>{t('First serve')}</span>
            <div className="tabs" role="group" aria-label={t('First serve')}>
              {(['us', 'them'] as const).map((s) => <button key={s} aria-pressed={server === s} onClick={() => setServer(s)}>{s === 'us' ? match.team : match.opponent}</button>)}
            </div>
          </div>
        </div>
      )}
      <div className="actions">
        <button className="primary" disabled={!chosen.length} onClick={submit}>{t('Confirm')} ({chosen.length})</button>
        {follow && placed.length > 0 && !complete && <span className="muted">{t('{n} of 6 placed: our rotations need all six.', { n: placed.length })}</span>}
      </div>
    </Dialog>
  )
}
