import { expect, it } from 'vitest'
import type { Camp } from '../../src/lib/modele.ts'
import { BROUILLON_VIDE, conclure, frapper, pointer, type Brouillon, type Effet } from '../../src/lib/saisie.ts'

const joueurs = [1, 7, 12].map((numero) => ({ id: `j-${numero}`, numero, nom: '', poste: '' }))
// Sur un clavier AZERTY, la touche « 7 » sans Maj produit « è ».
const AZERTY: Record<string, string> = { 1: '&', 2: 'é', 4: "'", 5: '(', 7: 'è', 9: 'ç' }
function taper(touches: string, camp: Camp = 'nous', t = 10): Effet | null {
  let b: Brouillon = BROUILLON_VIDE
  let e: Effet | null = null
  for (const c of touches) {
    e = frapper(b, /\d/.test(c) ? { key: AZERTY[c] ?? c, code: `Digit${c}` } : { key: c, code: 'Key?' }, t++, joueurs, camp)
    if (e?.genre === 'brouillon') b = e.brouillon
  }
  return e
}

it('note une action en trois touches, au moment de la première', () => {
  expect(taper('7a4')).toEqual({ genre: 'action', t: 10, action: { type: 'attaque', numero: 7, resultat: '++' } })
  expect(taper('12s-')).toMatchObject({ action: { type: 'service', numero: 12, resultat: '-' } })
  expect(taper('1p2')).toMatchObject({ action: { type: 'passe', resultat: 'M+' } })
})
it('note un point sans joueuse', () => expect(taper('f')).toMatchObject({ action: { type: 'faute_adverse' } }))
it('corrige un numéro ou un geste mal tapé', () => {
  expect(taper('17a1')).toMatchObject({ action: { numero: 7 } })
  expect(taper('7sa1')).toMatchObject({ action: { type: 'attaque' } })
})
it('explique ce qui manque', () => {
  for (const x of ['9', 'a', '7a9']) expect(taper(x)).toMatchObject({ genre: 'erreur' })
})
it('accepte une adversaire inconnue ou sans numéro', () => {
  expect(taper('23a4', 'eux')).toMatchObject({ action: { numero: 23 } })
  expect(taper('a4', 'eux')).toMatchObject({ action: { numero: null } })
})
it('accepte le tiret d’un clavier AZERTY', () => {
  const b: Brouillon = { numero: '7', geste: 'attaque', t: 3 }
  expect(frapper(b, { key: '-', code: 'Digit6' }, 5, joueurs, 'nous')).toMatchObject({ t: 3, action: { resultat: '-' } })
})
it('garde le départ et l’arrivée', () => {
  const b = pointer(pointer({ numero: '6', geste: 'attaque', t: 3 }, [8, 7]), [2, 15])
  expect(conclure(b, '++', 9)).toMatchObject({ t: 3, action: { de: [8, 7], vers: [2, 15] } })
  expect(pointer(b, [1, 1])).toMatchObject({ de: [1, 1], vers: undefined })
})
