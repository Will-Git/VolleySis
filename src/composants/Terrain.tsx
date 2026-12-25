import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { decrire } from '../lib/format.ts'
import type { Action, Position } from '../lib/modele.ts'
import { PROFONDEUR_SERVICE } from '../lib/saisie.ts'
import { FILET, LARGEUR, LONGUEUR, MARGE, centreZone } from '../lib/terrain.ts'

const LARGE = LARGEUR + 2 * MARGE
const LONG = LONGUEUR + 2 * MARGE
const CX = LARGEUR / 2

/** Point, ballon en jeu ou faute : trois traits différents, pas seulement trois couleurs. */
export const issue = (a: Action) => (a.resultat === '++' ? 'gagnant' : a.resultat === '-' ? 'faute' : 'enjeu')

/**
 * Terrain vu de dessus, adversaire en haut. `rotation` tourne l'affichage pour suivre l'angle de la caméra ;
 * les positions enregistrées ne changent pas.
 */
export function Terrain({ rotation = 0, pointer, service, choisir, zones, children, etiquette }: {
  rotation?: 0 | 90 | 180 | 270
  /** Clic n'importe où sur le terrain. */
  pointer?: (p: Position) => void
  /** Montre d'où un premier clic commence un service. */
  service?: boolean
  /** Clic sur une de nos six zones. */
  choisir?: (zone: number) => void
  /** Texte de chaque zone : numéro seul par défaut. */
  zones?: { camp: 'nous' | 'eux'; texte: (zone: number) => string; intensite?: (zone: number) => number; active?: number }
  children?: ReactNode
  etiquette: string
}) {
  const repere = useRef<SVGGElement>(null)
  const couche = rotation % 180 !== 0
  const [l, h] = couche ? [LONG, LARGE] : [LARGE, LONG]

  const clic = (e: PointerEvent) => {
    const m = repere.current?.getScreenCTM()
    if (!pointer || !m) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    pointer([Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10])
  }
  const texte = (x: number, y: number, t: string, classe: string) => (
    <text x={x} y={y} className={classe} transform={`rotate(${-rotation} ${x} ${y})`} dy=".35em">{t}</text>
  )

  const textes = [1, 2, 3, 4, 5, 6].map((z) => {
      const [x, y] = centreZone(z)
      const [cx, cy] = zones?.camp === 'eux' ? [LARGEUR - x, LONGUEUR - y] : [x, y]
      const fonce = zones?.active === z || (zones?.intensite?.(z) ?? 0) > 0.5
      return <g key={z}>{texte(cx, cy, zones ? zones.texte(z) : String(z), fonce ? 'texte-zone fonce' : 'texte-zone')}</g>
    })

  return (
    <svg className={`terrain ${pointer ? 'cliquable' : ''}`} viewBox={`${-l / 2} ${-h / 2} ${l} ${h}`} role="img" aria-label={etiquette} onPointerDown={clic}>
      <g ref={repere} transform={`rotate(${rotation}) translate(${-CX} ${-FILET})`}>
        <rect x={-MARGE} y={-MARGE} width={LARGE} height={LONG} className="sol" />
        <rect width={LARGEUR} height={LONGUEUR} className="surface" />
        {service && <rect className="zone-service" x={-MARGE} y={-MARGE} width={LARGE} height={MARGE + PROFONDEUR_SERVICE} />}
        {[1, 2, 3, 4, 5, 6].map((z) => {
          const [x, y] = centreZone(z)
          const avant = z >= 2 && z <= 4
          const nous = zones?.camp !== 'eux'
          const centre: Position = nous ? [x, y] : [LARGEUR - x, LONGUEUR - y]
          const haut = nous ? (avant ? 9 : 12) : avant ? 6 : 0
          return (
            <g key={z} className={`zone ${choisir ? 'cliquable' : ''} ${zones?.active === z ? 'active' : ''}`} onClick={choisir && (() => choisir(z))}>
              <rect x={centre[0] - 1.5} y={haut} width={3} height={avant ? 3 : 6} fillOpacity={zones?.active === z ? 1 : (zones?.intensite?.(z) ?? 0)} />
            </g>
          )
        })}
        <path className="lignes" d={`M0 0H9V18H0Z M0 6H9 M0 12H9`} />
        <path className="filet" d="M-.6 9H9.6" />
        {texte(CX, -MARGE + 0.7, 'Adversaire', 'texte-camp')}
        {service && texte(CX, 0.95, 'Service', 'texte-camp')}
        {service && texte(CX, 7.4, 'Attaque', 'texte-camp')}
        {texte(CX, LONGUEUR + MARGE - 0.7, 'Nous', 'texte-camp')}
        {/* En saisie, la flèche en cours passe devant ; en analyse, les textes restent lisibles au-dessus. */}
        {pointer ? <>{textes}{children}</> : <>{children}{textes}</>}
      </g>
    </svg>
  )
}

/** Flèche du départ à l'arrivée. */
export function Fleche({ de, vers, classe, titre, onClick }: { de: Position; vers: Position; classe: string; titre?: string; onClick?: () => void }) {
  const [dx, dy] = [vers[0] - de[0], vers[1] - de[1]]
  const long = Math.hypot(dx, dy) || 1
  const [ux, uy] = [dx / long, dy / long]
  const t = 0.42
  const base = [vers[0] - ux * t * 1.5, vers[1] - uy * t * 1.5]
  return (
    <g className={`fleche ${classe} ${onClick ? 'cliquable' : ''}`} onClick={onClick}>
      {titre && <title>{titre}</title>}
      {onClick && <path className="prise" d={`M${de}L${vers}`} />}
      <path className="trait" d={`M${de}L${base}`} />
      <path className="pointe" d={`M${vers}L${base[0] - uy * t * 0.7} ${base[1] + ux * t * 0.7}L${base[0] + uy * t * 0.7} ${base[1] - ux * t * 0.7}Z`} />
      <circle cx={de[0]} cy={de[1]} r={0.16} />
    </g>
  )
}

export const FlechesActions = ({ actions, voir }: { actions: Action[]; voir?: (a: Action) => void }) =>
  // Les points gagnants sont dessinés en dernier, au-dessus des autres.
  [...actions]
    .sort((a, b) => Number(issue(a) === 'gagnant') - Number(issue(b) === 'gagnant'))
    .map((a) => a.de && a.vers && <Fleche key={a.id} de={a.de} vers={a.vers} classe={issue(a)} titre={`${decrire(a)}${a.maniere ? `, ${a.maniere.toLowerCase()}` : ''}`} onClick={voir && (() => voir(a))} />)

/** Orientation choisie, gardée d'un match à l'autre. */
export function useRotation() {
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(() => {
    const r = Number(localStorage.getItem('volleysis.rotation'))
    return r === 90 || r === 180 || r === 270 ? r : 0
  })
  const tourner = () =>
    setRotation((r) => {
      const suivante = ((r + 90) % 360) as typeof r
      localStorage.setItem('volleysis.rotation', String(suivante))
      return suivante
    })
  return { rotation, tourner }
}
