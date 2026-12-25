import { formatNumber, language, t } from '../i18n/index.ts'
import { EVENTS, resultDef, skillDef, type Action, type Match, type Player } from './model.ts'
import { endZone, startZone } from './stats.ts'

type Rosters = Pick<Match, 'players' | 'opponentPlayers'>

export function clock(s: number): string {
  const n = Math.max(0, Math.floor(s))
  const h = Math.floor(n / 3600)
  const m = Math.floor((n % 3600) / 60)
  const sec = String(n % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export const longDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' })
}

export const fileSize = (n: number) =>
  n < 1e6 ? t('{n} KB', { n: Math.ceil(n / 1e3) }) : n < 1e9 ? t('{n} MB', { n: formatNumber(n / 1e6, 1) }) : t('{n} GB', { n: formatNumber(n / 1e9, 1) })

export const playerName = (p: Player | null | undefined) => (p ? `${p.number}${p.name ? ` ${p.name}` : ''}` : '')

/** "4 → 5", or null when the path was not recorded. */
export function pathOf(a: Action): string | null {
  const [from, to] = [startZone(a), endZone(a)]
  return from && to ? `${from} → ${typeof to === 'number' ? to : t(to)}` : null
}

/** Who did the action. Empty for a point without a player. */
export function actor(a: Action, m: Rosters): string {
  if (a.type !== 'substitution' && !skillDef(a.type)) return ''
  if (a.side === 'us') return playerName(m.players.find((p) => p.id === a.playerId))
  return `${t('Opp.')} ${playerName(m.opponentPlayers.find((p) => p.id === a.playerId))}`.trim()
}

/** The rosters are only used to name the player going out. */
export function describe(a: Action, m?: Rosters): string {
  if (a.type === 'substitution') {
    const out = playerName(m?.players.find((p) => p.id === a.outId))
    return out ? t('comes in for {player}', { player: out }) : t('comes in')
  }
  const skill = skillDef(a.type)
  if (!skill) return t(EVENTS.find((e) => e.id === a.type)!.label)
  const result = resultDef(a)
  return [
    t('{skill}: {result}', { skill: t(skill.label), result: result ? t(result.label).toLowerCase() : '?' }),
    pathOf(a)?.toLowerCase(),
    a.zone && t('zone {n}', { n: a.zone }),
  ].filter(Boolean).join(', ')
}

export const caption = (a: Action, m: Rosters) => [actor(a, m), describe(a, m)].filter(Boolean).join(', ')

export function clipFileName(a: Action, m: Rosters): string {
  const s = Math.floor(a.t)
  const time = `${String(Math.floor(s / 60)).padStart(3, '0')}m${String(s % 60).padStart(2, '0')}`
  return `set${a.set}_${time}_${caption(a, m)}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w-]+/g, '-')
    .toLowerCase()
}
