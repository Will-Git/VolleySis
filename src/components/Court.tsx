import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { t } from '../i18n/index.ts'
import { LENGTH, MARGIN, NET, WIDTH, zoneCentre } from '../lib/court.ts'
import { SERVE_DEPTH } from '../lib/entry.ts'
import { describe } from '../lib/format.ts'
import { styleLabel, type Action, type Point } from '../lib/model.ts'

const FULL_WIDTH = WIDTH + 2 * MARGIN
const FULL_LENGTH = LENGTH + 2 * MARGIN
const CENTRE = WIDTH / 2
const ZONES = [1, 2, 3, 4, 5, 6]

/** Point, ball in play or error: three different strokes, not only three colours. */
export const outcome = (a: Action) => (a.result === '++' ? 'won' : a.result === '-' ? 'lost' : 'in-play')

/**
 * Court seen from above, opponent at the top. `rotation` turns the display to match the camera angle;
 * the stored positions do not change.
 */
export function Court({ rotation = 0, onPoint, serveArea, onZone, zones, children, label }: {
  rotation?: 0 | 90 | 180 | 270
  /** Click anywhere on the court. */
  onPoint?: (p: Point) => void
  /** Shows where a first click starts a serve. */
  serveArea?: boolean
  /** Click on one of our six zones. */
  onZone?: (zone: number) => void
  /** Text of each zone: only its number by default. */
  zones?: { side: 'us' | 'them'; text: (zone: number) => string; intensity?: (zone: number) => number; active?: number }
  children?: ReactNode
  label: string
}) {
  const frame = useRef<SVGGElement>(null)
  const sideways = rotation % 180 !== 0
  const [w, h] = sideways ? [FULL_LENGTH, FULL_WIDTH] : [FULL_WIDTH, FULL_LENGTH]

  const click = (e: PointerEvent) => {
    const m = frame.current?.getScreenCTM()
    if (!onPoint || !m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    onPoint([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10])
  }
  const text = (x: number, y: number, content: string, className: string) => (
    <text x={x} y={y} className={className} transform={`rotate(${-rotation} ${x} ${y})`} dy=".35em">{content}</text>
  )

  const zoneTexts = ZONES.map((z) => {
    const [x, y] = zoneCentre(z)
    const [cx, cy] = zones?.side === 'them' ? [WIDTH - x, LENGTH - y] : [x, y]
    const dark = zones?.active === z || (zones?.intensity?.(z) ?? 0) > 0.5
    return <g key={z}>{text(cx, cy, zones ? zones.text(z) : String(z), dark ? 'zone-text dark' : 'zone-text')}</g>
  })

  return (
    <svg className={`court ${onPoint ? 'clickable' : ''}`} viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} role="img" aria-label={label} onPointerDown={click}>
      <g ref={frame} transform={`rotate(${rotation}) translate(${-CENTRE} ${-NET})`}>
        <rect x={-MARGIN} y={-MARGIN} width={FULL_WIDTH} height={FULL_LENGTH} className="ground" />
        <rect width={WIDTH} height={LENGTH} className="surface" />
        {serveArea && <rect className="serve-area" x={-MARGIN} y={-MARGIN} width={FULL_WIDTH} height={MARGIN + SERVE_DEPTH} />}
        {ZONES.map((z) => {
          const [x, y] = zoneCentre(z)
          const front = z >= 2 && z <= 4
          const ours = zones?.side !== 'them'
          const centre: Point = ours ? [x, y] : [WIDTH - x, LENGTH - y]
          const top = ours ? (front ? 9 : 12) : front ? 6 : 0
          return (
            <g key={z} className={`zone ${onZone ? 'clickable' : ''} ${zones?.active === z ? 'active' : ''}`} onClick={onZone && (() => onZone(z))}>
              <rect x={centre[0] - 1.5} y={top} width={3} height={front ? 3 : 6} fillOpacity={zones?.active === z ? 1 : (zones?.intensity?.(z) ?? 0)} />
            </g>
          )
        })}
        <path className="lines" d="M0 0H9V18H0Z M0 6H9 M0 12H9" />
        <path className="net" d="M-.6 9H9.6" />
        {text(CENTRE, -MARGIN + 0.7, t('Opponent'), 'side-text')}
        {serveArea && text(CENTRE, 0.95, t('Serve'), 'side-text')}
        {serveArea && text(CENTRE, 7.4, t('Attack'), 'side-text')}
        {text(CENTRE, LENGTH + MARGIN - 0.7, t('Us'), 'side-text')}
        {/* While recording, the arrow being drawn is in front; in the analysis, texts stay readable above the arrows. */}
        {onPoint ? <>{zoneTexts}{children}</> : <>{children}{zoneTexts}</>}
      </g>
    </svg>
  )
}

/** Arrow from the start to the end. */
export function Arrow({ from, to, className, title, onClick }: { from: Point; to: Point; className: string; title?: string; onClick?: () => void }) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const length = Math.hypot(dx, dy) || 1
  const [ux, uy] = [dx / length, dy / length]
  const size = 0.42
  const base = [to[0] - ux * size * 1.5, to[1] - uy * size * 1.5]
  return (
    <g className={`arrow ${className} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      {title && <title>{title}</title>}
      {onClick && <path className="hit-area" d={`M${from}L${to}`} />}
      <path className="shaft" d={`M${from}L${base}`} />
      <path className="head" d={`M${to}L${base[0] - uy * size * 0.7} ${base[1] + ux * size * 0.7}L${base[0] + uy * size * 0.7} ${base[1] - ux * size * 0.7}Z`} />
      <circle cx={from[0]} cy={from[1]} r={0.16} />
    </g>
  )
}

export const ActionArrows = ({ actions, onOpen }: { actions: Action[]; onOpen?: (a: Action) => void }) =>
  // Winning balls are drawn last, above the others.
  [...actions]
    .sort((a, b) => Number(outcome(a) === 'won') - Number(outcome(b) === 'won'))
    .map((a) => a.from && a.to && <Arrow key={a.id} from={a.from} to={a.to} className={outcome(a)} title={`${describe(a)}${a.style ? `, ${t(styleLabel(a.style)).toLowerCase()}` : ''}`} onClick={onOpen && (() => onOpen(a))} />)

const ROTATION_KEY = 'volleysis.rotation'

/** Chosen orientation, kept from one match to the next. */
export function useRotation() {
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(() => {
    const r = Number(localStorage.getItem(ROTATION_KEY))
    return r === 90 || r === 180 || r === 270 ? r : 0
  })
  const rotate = () =>
    setRotation((r) => {
      const next = ((r + 90) % 360) as typeof r
      localStorage.setItem(ROTATION_KEY, String(next))
      return next
    })
  return { rotation, rotate }
}
