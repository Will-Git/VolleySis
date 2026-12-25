import { describe, expect, it } from 'vitest'
import { matchExemple } from '../../src/lib/exemple.ts'
import { REGLAGES_DEFAUT, changerSet, pointDe, preparerPartage, scores, setPour, setTermine, setsGagnes, validerMatch, type Action } from '../../src/lib/modele.ts'
import { indicateur, statistiques } from '../../src/lib/stats.ts'
import { centreZone, destination, zoneDe } from '../../src/lib/terrain.ts'

let n = 0
/** Une action toutes les 20 secondes : autant d'échanges différents. */
const a = (x: Partial<Action> = {}): Action => ({ id: `act${n++}`, t: n * 20, set: 1, camp: 'nous', type: 'attaque', joueurId: 'j-07', resultat: '++', ...x })
const points = (nous: number, eux: number) => [
  ...Array.from({ length: nous }, () => a()),
  ...Array.from({ length: eux }, () => a({ type: 'point_adverse', joueurId: null, resultat: null })),
]

describe('points et sets', () => {
  it('attribue le point selon le résultat et l’équipe', () => {
    expect(pointDe(a())).toBe('nous')
    expect(pointDe(a({ camp: 'eux' }))).toBe('eux')
    expect(pointDe(a({ camp: 'eux', type: 'service', resultat: '-' }))).toBe('nous')
    expect(pointDe(a({ resultat: '+' }))).toBeNull()
    expect(pointDe(a({ type: 'reception' }))).toBeNull()
    expect(pointDe(a({ pointForce: 'aucun' }))).toBeNull()
    expect(pointDe(a({ camp: 'eux', pointForce: 'nous' }))).toBe('nous')
  })
  it('ne compte qu’un point quand les deux équipes sont notées', () => {
    const l = [
      a({ t: 10, camp: 'eux' }),
      a({ t: 11, type: 'defense', resultat: '-' }),
      a({ t: 14, type: 'service', resultat: '++' }),
      a({ t: 15, camp: 'eux', type: 'reception', resultat: '-' }),
    ]
    expect(scores(l)).toEqual([{ set: 1, nous: 1, eux: 1 }])
  })
  it('termine un set à deux points d’écart, à 15 pour le dernier', () => {
    expect(setTermine({ set: 1, nous: 25, eux: 24 }, REGLAGES_DEFAUT)).toBe(false)
    expect(setTermine({ set: 1, nous: 26, eux: 24 }, REGLAGES_DEFAUT)).toBe(true)
    expect(setTermine({ set: 5, nous: 15, eux: 13 }, REGLAGES_DEFAUT)).toBe(true)
  })
  it('passe au set suivant tout seul, même en revenant en arrière', () => {
    const s1 = points(25, 10)
    const fin = Math.max(...s1.map((x) => x.t))
    expect(setPour(fin + 1, s1, REGLAGES_DEFAUT)).toBe(2)
    expect(setPour(s1[5].t, s1, REGLAGES_DEFAUT)).toBe(1)
    expect(setPour(0, [], REGLAGES_DEFAUT)).toBe(1)
  })
  it('ne compte que les sets terminés', () => {
    expect(setsGagnes([{ set: 1, nous: 25, eux: 20, fini: true }, { set: 2, nous: 3, eux: 5, fini: false }])).toBe('1–0')
    expect(setsGagnes([])).toBe('')
  })
  it('déplace la limite entre deux sets', () => {
    const l = points(4, 0)
    expect(changerSet(l, l[2].id, 2).map((x) => x.set)).toEqual([1, 1, 2, 2])
  })
})

describe('terrain', () => {
  it('numérote les zones du point de vue de chaque équipe', () => {
    expect(zoneDe([8.5, 8])).toBe(4)
    expect(zoneDe([0.5, 8])).toBe(2)
    expect(zoneDe([0.5, -1])).toBe(1)
    expect(zoneDe([8.5, 17])).toBe(1)
    expect(zoneDe([0.5, 10])).toBe(4)
    for (const z of [1, 2, 3, 4, 5, 6]) expect(zoneDe(centreZone(z))).toBe(z)
  })
  it('reconnaît un ballon dehors ou dans le filet', () => {
    expect(destination([9.4, 15])).toBe('Dehors')
    expect(destination([4, 18.5])).toBe('Dehors')
    expect(destination([4, 8.7])).toBe('Filet')
    expect(destination([4, 15])).toBe(6)
  })
})

describe('statistiques', () => {
  it('reprend les formules de la feuille du club', () => {
    const l = (...codes: Action['resultat'][]) => codes.map((resultat) => a({ resultat }))
    expect(indicateur('attaque', l('++', '++', '0', '-'))).toEqual({ texte: '+25 %', avis: 'bon' })
    expect(indicateur('service', l('-', '0'))).toEqual({ texte: '−50 %', avis: 'faible' })
    expect(indicateur('defense', l('+', '+', '-', '0'))).toEqual({ texte: '+25 %', avis: 'bon' })
    expect(indicateur('reception', l('++', '+', '0', '-'))).toEqual({ texte: '1,5', avis: '' })
    expect(indicateur('passe', l('P+', 'M+', 'P-', 'P+'))).toEqual({ texte: '75 %', avis: '' })
    expect(indicateur('bloc', l('X', '++'))).toEqual({ texte: '+50 %', avis: 'bon' })
  })
  it('le match d’exemple est valide et complet', () => {
    const m = matchExemple('exemple')
    expect(validerMatch(structuredClone(m))).toBeTruthy()
    expect(scores(m.actions).every((s) => setTermine(s, m.reglages))).toBe(true)
    for (const [camp, effectif] of [['nous', m.joueurs], ['eux', m.joueursAdverses]] as const) {
      const { lignes, total } = statistiques(effectif, m.actions, camp)
      expect(total.gestes.attaque.length).toBeGreaterThan(20)
      expect(lignes.reduce((s, l) => s + l.gestes.attaque.length, 0)).toBe(total.gestes.attaque.length)
    }
  })
})

describe('partage et import', () => {
  const m = { ...matchExemple('exemple'), video: { nom: 'prive.mp4', taille: 1 } }
  it('retire les noms, l’adversaire et les informations privées', () => {
    const p = preparerPartage(m, { avecNoms: false, avecEquipe: true, avecAdversaire: false })
    expect(JSON.stringify(p)).not.toMatch(/Sacha|prive\.mp4/)
    expect(p.actions.every((x) => x.camp === 'nous')).toBe(true)
    expect(p.joueursAdverses).toEqual([])
    expect(p.sets).toMatchObject(scores(m.actions))
  })
  it('refuse un fichier incohérent', () => {
    expect(() => validerMatch({ ...m, id: '../x' })).toThrow()
    expect(() => validerMatch({ ...m, joueurs: [] })).toThrow()
    expect(() => validerMatch({ ...m, actions: [a({ joueurId: null, de: [1] as never })] })).toThrow()
    expect(() => validerMatch(null)).toThrow()
  })
})
