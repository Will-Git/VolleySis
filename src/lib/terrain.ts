import type { Position } from './modele.ts'

// Repère du terrain, en mètres : x de 0 à 9 dans la largeur, y de 0 à 18 dans la longueur, filet à y = 9.
// L'adversaire occupe toujours y < 9 et notre équipe y > 9, quel que soit le côté réel pendant le set.

export const LARGEUR = 9
export const LONGUEUR = 18
export const FILET = 9
/** Marge dessinée autour du terrain, pour les services et les ballons dehors. */
export const MARGE = 2.5

/** Zone de 1 à 6, vue par l'équipe qui occupe ce côté du terrain. Avant et arrière sont séparés par la ligne des 3 m. */
export function zoneDe([x, y]: Position): number {
  const adverse = y < FILET
  const colonne = x < 3 ? 0 : x < 6 ? 1 : 2
  const avant = adverse ? y >= FILET - 3 : y <= FILET + 3
  // Face au filet, la droite de l'adversaire est du côté x = 0, la nôtre du côté x = 9.
  const depuisGauche = adverse ? 2 - colonne : colonne
  return (avant ? [4, 3, 2] : [5, 6, 1])[depuisGauche]
}

export type Destination = number | 'Dehors' | 'Filet'

/** Arrivée d'un ballon joué par l'adversaire vers notre terrain. */
export function destination(p: Position): Destination {
  const [x, y] = p
  if (y < FILET) return 'Filet'
  if (x < 0 || x > LARGEUR || y > LONGUEUR) return 'Dehors'
  return zoneDe(p)
}

/** Centre d'une zone de notre côté du terrain. */
export const centreZone = (zone: number): Position => {
  const colonne = { 4: 0, 5: 0, 3: 1, 6: 1, 2: 2, 1: 2 }[zone] ?? 1
  return [colonne * 3 + 1.5, zone >= 2 && zone <= 4 ? 10.5 : 15]
}
