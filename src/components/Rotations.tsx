import { t, tn } from '../i18n/index.ts'
import type { Side } from '../lib/model.ts'
import { byRotation, type Rally } from '../lib/rotation.ts'
import { FitToSpace } from './FitToSpace.tsx'
import type { Play } from './Statistics.tsx'

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** Points won and lost in each rotation of a team. */
export function Rotations({ side, rallies, onPlay }: { side: Side; rallies: Rally[]; onPlay?: Play }) {
  const followed = rallies.filter((r) => r.formation[side] !== null)
  const lines = byRotation(rallies, side)
  const longest = Math.max(1, ...lines.flatMap((l) => [l.won.length, l.lost.length]))

  const link = (l: Rally[], title: string) =>
    !l.length ? <span className="none">0</span>
      : onPlay
        ? <button className="figure" title={tn(l.length, 'Watch {n} passage', 'Watch {n} passages')} aria-label={`${l.length}, ${title}`} onClick={() => onPlay(l.map((r) => r.action), title)}>{l.length}</button>
        : l.length
  const row = (name: string, won: Rally[], lost: Rally[]) => {
    const when = (l: Rally[], serving: boolean) => l.filter((r) => (r.formation.serving === side) === serving)
    const difference = won.length - lost.length
    return <>
      <th scope="row">{name}</th>
      <td>{link(won, `${name}, ${t('points won')}`)}</td>
      <td>{link(lost, `${name}, ${t('points lost')}`)}</td>
      <td className={`difference ${difference > 0 ? 'ahead' : difference < 0 ? 'behind' : ''}`}><b>{won.length + lost.length ? signed(difference) : ''}</b></td>
      {[true, false].map((serving) => {
        const [w, l] = [when(won, serving), when(lost, serving)]
        const phase = serving ? t('on serve') : t('on reception')
        return <td key={String(serving)} className="group-start">
          {w.length + l.length > 0 && <>{link(w, `${name}, ${phase}, ${t('points won')}`)} – {link(l, `${name}, ${phase}, ${t('points lost')}`)} <small>{Math.round((w.length / (w.length + l.length)) * 100)} %</small></>}
        </td>
      })}
    </>
  }

  if (!followed.length)
    return (
      <p className="empty">
        {side === 'us'
          ? t('No rotation to show. In Recording, open the lineup of the set and place the six players: the rotations then follow from the points, even for a match already recorded.')
          : t('No rotation to show. In Recording, open the lineup of the set and give the position of the opposing setter: the rotations then follow from the points, even for a match already recorded.')}
      </p>
    )
  return (
    <FitToSpace>
          <div className="rotations">
            <table>
              <thead><tr>{[t('Setter in'), t('Won'), t('Lost'), t('Gap')].map((x) => <th key={x} scope="col">{x}</th>)}<th scope="col" className="group-start">{t('On serve')}</th><th scope="col" className="group-start">{t('On reception')}</th><th aria-hidden /></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.rotation}>
                    {row(`P${l.rotation}`, l.won, l.lost)}
                    <td className="split" aria-hidden><i className="won" style={{ width: `${(l.won.length / longest) * 4.5}rem` }} /><i className="lost" style={{ width: `${(l.lost.length / longest) * 4.5}rem` }} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>{row(t('Total'), followed.filter((r) => r.winner === side), followed.filter((r) => r.winner !== side))}<td className="legend-cell" aria-hidden><span><i className="won" />{t('Won')}</span><span><i className="lost" />{t('Lost')}</span></td></tr></tfoot>
            </table>
            <p className="muted">
              {t('P1: the setter is in position 1, and so on.')}{' '}
              {followed.length < rallies.length && tn(rallies.length - followed.length, '{n} point is left out: the starting positions of its set are missing.', '{n} points are left out: the starting positions of their set are missing.')}
            </p>
          </div>
    </FitToSpace>
  )
}
