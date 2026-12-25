import type { Point } from './model.ts'

// Court axes, in metres: x from 0 to 9 across, y from 0 to 18 along, net at y = 9.
// The opponent is always at y < 9 and our team at y > 9, whichever side they really play on during the set.

export const WIDTH = 9
export const LENGTH = 18
export const NET = 9
/** Margin drawn around the court, for serves and balls out. */
export const MARGIN = 2.5

/** Zone from 1 to 6, as seen by the team on that side of the court. The 3 m line separates front and back. */
export function zoneOf([x, y]: Point): number {
  const theirs = y < NET
  const column = x < 3 ? 0 : x < 6 ? 1 : 2
  const front = theirs ? y >= NET - 3 : y <= NET + 3
  // Facing the net, the opponent's right is at x = 0 and ours at x = 9.
  const fromLeft = theirs ? 2 - column : column
  return (front ? [4, 3, 2] : [5, 6, 1])[fromLeft]
}

export type Destination = number | 'Out' | 'Net'

/** Where a ball played by the opponent towards our side ends. */
export function destination(p: Point): Destination {
  const [x, y] = p
  if (y < NET) return 'Net'
  if (x < 0 || x > WIDTH || y > LENGTH) return 'Out'
  return zoneOf(p)
}

/** Centre of a zone on our side. */
export const zoneCentre = (zone: number): Point => {
  const column = { 4: 0, 5: 0, 3: 1, 6: 1, 2: 2, 1: 2 }[zone] ?? 1
  return [column * 3 + 1.5, zone >= 2 && zone <= 4 ? 10.5 : 15]
}
