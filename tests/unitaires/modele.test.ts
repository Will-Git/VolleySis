import { describe, expect, it } from 'vitest'
import { matchExemple } from '../../src/lib/exemple.ts'
import { REGLAGES_DEFAUT, ajouterVideos, changerSet, placerVideo, pointDe, preparerPartage, retirerVideo, scores, setPour, setTermine, setsGagnes, surLeTerrain, validerMatch, type Action } from '../../src/lib/modele.ts'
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
    const m = { actions: s1, reglages: REGLAGES_DEFAUT, videos: [] }
    const fin = Math.max(...s1.map((x) => x.t))
    expect(setPour({ t: fin + 1 }, m)).toBe(2)
    expect(setPour({ t: s1[5].t }, m)).toBe(1)
    expect(setPour({ t: 0 }, { ...m, actions: [] })).toBe(1)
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

describe('une vidéo par set', () => {
  const vide = { ...matchExemple('exemple'), actions: [] as Action[] }
  const f = (nom: string) => ({ id: `id-${nom}`, nom, taille: 1 })
  it('range les vidéos par set, d’après leur nom ou leur ordre', () => {
    expect(ajouterVideos(vide, [f('Set 2.mp4'), f('Set 1.mp4')]).videos.map((v) => [v.nom, v.set])).toEqual([['Set 1.mp4', 1], ['Set 2.mp4', 2]])
    expect(ajouterVideos(vide, [f('IMG_10.mov'), f('IMG_9.mov')]).videos.map((v) => [v.nom, v.set])).toEqual([['IMG_9.mov', 1], ['IMG_10.mov', 2]])
  })
  it('garde chaque action sur sa vidéo quand une autre s’insère avant', () => {
    const m = { ...ajouterVideos(vide, [f('Set 2.mp4')]), actions: [a({ t: 5, set: 2 })] }
    const suite = ajouterVideos(m, [f('Set 1.mp4')])
    expect(suite.actions[0]).toMatchObject({ video: 1, set: 2 })
    expect(retirerVideo(suite, 'id-Set 1.mp4').actions[0].video).toBeUndefined()
  })
  it('compte et range les actions vidéo après vidéo', () => {
    const m = { ...ajouterVideos(vide, [f('Set 1.mp4'), f('Set 2.mp4')]), actions: points(25, 10) }
    // Le set 1 est fini, mais sa vidéo ne déborde pas sur le set 2, qui a la sienne.
    expect(setPour({ t: 1e5 }, m)).toBe(1)
    expect(setPour({ t: 3, video: 1 }, m)).toBe(2)
    // Le même moment dans deux vidéos n'est pas le même échange.
    expect(scores([a({ t: 10 }), a({ t: 12, video: 1, set: 2 })])).toHaveLength(2)
    expect(scores([a({ t: 10 }), a({ t: 12, video: 1, set: 2 })]).map((s) => s.nous)).toEqual([1, 1])
  })
  it('déplace les actions avec le set de la vidéo', () => {
    const m = { ...ajouterVideos(vide, [f('a.mp4'), f('b.mp4')]), actions: [a({ video: 1, set: 2 })] }
    expect(placerVideo(m, 'id-b.mp4', 3).actions[0]).toMatchObject({ video: 1, set: 3 })
  })
})

it('suit les changements, et repart de la composition au set suivant', () => {
  const m = matchExemple('exemple')
  const [x, y, z] = m.joueurs.map((j) => j.id)
  const joue = { ...m, compositions: { 1: [x, y] }, actions: [a({ type: 'changement', joueurId: z, sortante: x, resultat: null, t: 50 })] }
  expect([...surLeTerrain(joue, 1, { t: 10 })!]).toEqual([x, y])
  expect([...surLeTerrain(joue, 1, { t: 60 })!]).toEqual([y, z])
  expect([...surLeTerrain(joue, 2, { t: 90 })!]).toEqual([x, y])
  expect(scores(joue.actions)).toEqual([{ set: 1, nous: 0, eux: 0 }])
  expect(validerMatch(joue)).toBeTruthy()
  expect(preparerPartage(joue, { avecNoms: true, avecEquipe: true, avecAdversaire: false }).actions).toEqual([])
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
  const m = { ...matchExemple('exemple'), videos: [{ id: 'vid1', nom: 'prive.mp4', taille: 1, set: 1 }] }
  it('retire les noms, l’adversaire et les informations privées', () => {
    const p = preparerPartage(m, { avecNoms: false, avecEquipe: true, avecAdversaire: false })
    expect(JSON.stringify(p)).not.toMatch(/Sacha|prive\.mp4/)
    expect(p.actions.every((x) => x.camp === 'nous')).toBe(true)
    expect(p.joueursAdverses).toEqual([])
    expect(p.sets).toMatchObject(scores(m.actions))
  })
  it('reprend un match de la première version', () => {
    const { videos: _, compositions: __, ...ancien } = m
    const recu = validerMatch({ ...ancien, video: { nom: 'match.mp4', taille: 9 }, reglages: { ...m.reglages, avant: 4, apres: 4 } })
    expect(recu).not.toHaveProperty('video')
    expect(recu.videos).toEqual([{ id: 'video-1', nom: 'match.mp4', taille: 9, set: 1 }])
    expect(recu.reglages).toMatchObject({ avant: 3, apres: 5 })
    expect(recu.actions).toEqual(m.actions)
  })
  it('refuse un fichier incohérent', () => {
    expect(() => validerMatch({ ...m, id: '../x' })).toThrow()
    expect(() => validerMatch({ ...m, joueurs: [] })).toThrow()
    expect(() => validerMatch({ ...m, actions: [a({ joueurId: null, de: [1] as never })] })).toThrow()
    expect(() => validerMatch(null)).toThrow()
  })
})
