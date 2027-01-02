import { useEffect, useRef, useState, type FormEvent } from 'react'
import { t } from '../i18n/index.ts'
import { POSITIONS, type Match, type Player, type Settings } from '../lib/model.ts'
import { readRosters } from '../lib/roster.ts'
import { matches } from '../lib/storage.ts'

type Row = Omit<Player, 'number'> & { number: string }
const emptyRow = (): Row => ({ id: crypto.randomUUID(), number: '', name: '', position: '' })
const toRows = (l: Player[]) => (l.length ? l.map((p): Row => ({ ...p, number: String(p.number) })) : Array.from({ length: 7 }, emptyRow))

export function MatchForm({ title, match, templates = [], onSubmit, onClose }: {
  title: string
  match: Match
  /** Teams already recorded, with the match used as a template. */
  templates?: [team: string, matchId: string][]
  onSubmit: (m: Match) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [m, setM] = useState(match)
  const [rows, setRows] = useState(() => toRows(match.players))
  const [results, setResults] = useState<Record<string, string[]>>(() => Object.fromEntries(Object.entries(match.results ?? {}).map(([s, l]) => [s, l.map(String)])))
  const [imported, setImported] = useState<{ team: string; players: Player[] }[]>([])
  const [error, setError] = useState('')
  useEffect(() => dialog.current!.showModal(), [])

  const sets = Array.from({ length: m.settings.maxSets || 0 }, (_, i) => i + 1)
  const result = (set: number, i: number, team: string) => (
    <input type="number" min={0} max={99} aria-label={t('Set {n}, {team}', { n: set, team })} value={results[set]?.[i] ?? ''}
      onChange={(e) => setResults({ ...results, [set]: (results[set] ?? ['', '']).with(i, e.target.value) })} />
  )

  const used = new Set(match.actions.flatMap((a) => [a.playerId, a.outId]))
  const change = (id: string, p: Partial<Row>) => setRows((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const numberField = (key: keyof Settings, label: string, min: number, max: number) => (
    <label>
      {label}
      <input type="number" required min={min} max={max} value={m.settings[key]}
        onChange={(e) => setM({ ...m, settings: { ...m.settings, [key]: e.target.valueAsNumber } })} />
    </label>
  )

  const reuse = (id: string) =>
    matches.read(id).then(
      (x) => {
        setM({ ...m, team: x.team, settings: x.settings })
        setRows(toRows(x.players))
      },
      (e: Error) => setError(t(e.message)),
    )
  const take = (x: { players: Player[] }) => {
    setRows(toRows(x.players))
    setImported([])
  }
  const importFile = async (f: File) => {
    setError('')
    try {
      const l = readRosters(JSON.parse(await f.text()))
      if (l.length === 1) take(l[0])
      else setImported(l)
    } catch {
      setError(t('No roster found in this file.'))
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const filled = rows.filter((l) => l.number !== '' || l.name.trim())
    if (!filled.length) return setError(t('Add at least one player.'))
    if (filled.some((l) => l.number === '')) return setError(t('Every player needs a number: it is used to record actions.'))
    const numbers = filled.map((l) => Number(l.number))
    const duplicate = numbers.find((n, i) => numbers.indexOf(n) !== i)
    if (duplicate !== undefined) return setError(t('Number {number} is used twice.', { number: duplicate }))
    if (Object.values(results).some(([us, them]) => !us !== !them)) return setError(t('Give both scores of a set, or neither.'))
    const kept = new Set(filled.map((l) => l.id))
    const lineups = m.lineups && Object.fromEntries(Object.entries(m.lineups).map(([s, l]) => [s, l.filter((p) => kept.has(p))]))
    // A six missing a player can no longer be followed.
    const rotations = m.rotations && Object.fromEntries(Object.entries(m.rotations).map(([s, { us, ...r }]) => [s, us?.every((p) => kept.has(p)) ? { ...r, us } : { ...r, setter: undefined }]))
    onSubmit({
      ...m,
      ...(lineups && { lineups }),
      ...(rotations && { rotations }),
      results: Object.fromEntries(Object.entries(results).flatMap(([s, [us, them]]) => (us && them ? [[s, [Number(us), Number(them)]]] : []))),
      team: m.team.trim(),
      opponent: m.opponent.trim(),
      players: filled.map((l) => ({ ...l, name: l.name.trim(), number: Number(l.number) })),
    })
  }

  return (
    <dialog ref={dialog} onClose={onClose} className="form-dialog">
      <form onSubmit={submit}>
        <h2>{title}</h2>
        <div className="fields">
          <label>{t('My team')}<input required maxLength={100} value={m.team} onChange={(e) => setM({ ...m, team: e.target.value })} /></label>
          <label>{t('Opponent')}<input required maxLength={100} value={m.opponent} onChange={(e) => setM({ ...m, opponent: e.target.value })} /></label>
          <label>{t('Date')}<input type="date" required value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} /></label>
        </div>
        <div className="bar">
          <h3>{t('Players')}</h3>
          {templates.length > 1 && templates.map(([team, id]) => <button key={id} type="button" onClick={() => reuse(id)}>{t('Reuse {team}', { team })}</button>)}
          {match.actions.length === 0 && <label className="button">{t('Import a roster')}<input type="file" accept=".json,application/json" onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) importFile(f)
          }} /></label>}
          {imported.map((x) => <button key={x.team} type="button" className="primary" onClick={() => take(x)}>{x.team} ({x.players.length})</button>)}
        </div>
        <div className="roster">
          {rows.map((l, i) => (
            <div key={l.id} className="player-row">
              <input aria-label={t('Number, row {n}', { n: i + 1 })} placeholder={t('No.')} type="number" min={0} max={99} value={l.number} onChange={(e) => change(l.id, { number: e.target.value })} />
              <input aria-label={t('Name, row {n}', { n: i + 1 })} placeholder={t('Name')} maxLength={60} value={l.name} onChange={(e) => change(l.id, { name: e.target.value })} />
              <select aria-label={t('Position, row {n}', { n: i + 1 })} value={l.position} onChange={(e) => change(l.id, { position: e.target.value })}>
                <option value="">{t('Position')}</option>
                {POSITIONS.map((p) => <option key={p.id} value={p.id}>{t(p.label)}</option>)}
              </select>
              <button type="button" className="quiet" disabled={used.has(l.id)}
                title={used.has(l.id) ? t('This player has actions in this match') : t('Remove this player')}
                aria-label={t('Remove row {n}', { n: i + 1 })} onClick={() => setRows((x) => x.filter((y) => y.id !== l.id))}>×</button>
            </div>
          ))}
          <button type="button" onClick={() => setRows((l) => [...l, emptyRow()])}>{t('Add a player')}</button>
        </div>
        <details>
          <summary>{t('Set scores (optional)')}</summary>
          <div className="set-scores">
            {sets.map((s) => <div key={s}><span>{t('Set {n}', { n: s })}</span>{result(s, 0, m.team || t('My team'))} – {result(s, 1, m.opponent || t('Opponent'))}</div>)}
          </div>
        </details>
        <details>
          <summary>{t('Match format and clip length')}</summary>
          <div className="fields">
            {numberField('setPoints', t('Points per set'), 1, 99)}
            {numberField('lastSetPoints', t('Points in the last set'), 1, 99)}
            {numberField('maxSets', t('Maximum number of sets'), 1, 9)}
            {numberField('before', t('Seconds before the action'), 0, 60)}
            {numberField('after', t('Seconds after the action'), 1, 60)}
          </div>
        </details>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary">{t('Save')}</button>
          <button type="button" onClick={() => dialog.current!.close()}>{t('Cancel')}</button>
        </div>
      </form>
    </dialog>
  )
}
