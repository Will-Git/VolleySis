import { REGLAGES_DEFAUT, scores, setTermine, type Action, type Camp, type Joueur, type Match, type Position, type Resultat } from './modele.ts'

/** Match fictif, pour découvrir les statistiques sans rien saisir. */
export function matchExemple(id: string): Match {
  let graine = 20260
  const alea = () => {
    graine = (graine * 1103515245 + 12345) % 2147483648
    return graine / 2147483648
  }
  const tirer = <T,>(choix: [T, number][]): T => {
    let x = alea() * choix.reduce((s, c) => s + c[1], 0)
    for (const [v, poids] of choix) if ((x -= poids) < 0) return v
    return choix[0][0]
  }
  const effectif = (cle: string, l: [number, string, string][]): Joueur[] =>
    l.map(([numero, nom, poste]) => ({ id: `ex-${cle}${numero}`, numero, nom, poste }))
  const joueurs = effectif('n', [
    [1, 'Camille', 'Passeuse'],
    [9, 'Alix', 'Opposite'],
    [4, 'Noa', 'Centrale'],
    [12, 'Charlie', 'Centrale'],
    [7, 'Sacha', 'Ailière'],
    [11, 'Lou', 'Ailière'],
    [15, 'Eden', 'Libéro'],
  ])
  const joueursAdverses = effectif('a', [
    [3, '', 'Passeuse'],
    [6, '', 'Ailière'],
    [8, '', 'Opposite'],
    [10, '', 'Centrale'],
    [14, '', 'Ailière'],
  ])
  const j = (n: number) => `ex-n${n}`

  const actions: Action[] = []
  let t = 40
  const noter = (a: Omit<Action, 'id' | 't' | 'set' | 'camp'>, set: number, dt: number, camp: Camp = 'nous') => {
    t += dt
    actions.push({ id: `ex-a${actions.length}`, t: Math.round(t * 10) / 10, set, camp, ...a })
  }
  const autour = ([x, y]: Position, e: number): Position =>
    [x + (alea() - 0.5) * e, y + (alea() - 0.5) * e].map((v) => Math.round(v * 10) / 10) as Position
  const attaquer = (set: number) => {
    const [qui, zone] = tirer<[string, number]>([[[j(7), 4], 5], [[j(9), 2], 6], [[j(11), 4], 4], [[j(4), 3], 3], [[j(12), 3], 2]])
    noter({ type: 'passe', joueurId: j(1), resultat: tirer<Resultat>([['P+', 8], ['P-', 1], ['M+', 2], ['M-', 1]]), zone }, set, 1.5)
    const res = tirer<Resultat>([['++', 9], ['+', 4], ['0', 7], ['-', 4]])
    noter({ type: 'attaque', joueurId: qui, resultat: res }, set, 1.3)
    return res
  }
  const attaqueAdverse = (set: number, resultat: Resultat) => {
    // L'ailière 6 attaque surtout en diagonale depuis la zone 4, l'opposite 8 dans la ligne depuis la zone 2.
    const [numero, de, vers] = tirer<[number, Position, Position]>([
      [[6, [8.2, 7.8], [1.8, 15.5]], 6],
      [[6, [8.2, 7.8], [8, 16]], 2],
      [[14, [8.2, 7.8], [4.5, 16]], 4],
      [[8, [0.8, 7.8], [1, 15.8]], 5],
      [[8, [0.8, 7.8], [7.2, 13]], 2],
      [[10, [4.5, 8], [5.5, 13]], 3],
    ])
    const maniere = tirer([['Forte', 6], ['Placée', 3], ['Feinte', 2]])
    const arrivee = resultat === '-' ? ([vers[0], 19] as Position) : maniere === 'Feinte' ? ([4.5, 11] as Position) : vers
    noter({ type: 'attaque', joueurId: `ex-a${numero}`, resultat, de: autour(de, 1), vers: autour(arrivee, 2), maniere }, set, 3, 'eux')
  }

  for (let set = 1, gagnes = [0, 0]; Math.max(...gagnes) < 3; set++) {
    let nousServons = set % 2 === 1
    let serveur = 0
    for (;;) {
      const score = scores(actions).find((s) => s.set === set)
      if (score && setTermine(score, REGLAGES_DEFAUT)) {
        gagnes[score.nous > score.eux ? 0 : 1]++
        break
      }
      t += 14 + alea() * 12
      let point: boolean | null = null
      if (nousServons) {
        const res = tirer<Resultat>([['++', 2], ['+', 6], ['0', 13], ['-', 3]])
        noter({ type: 'service', joueurId: j([1, 7, 4, 9, 11, 12][serveur % 6]), resultat: res }, set, 0)
        if (res === '++') point = true
        if (res === '-') point = false
      } else {
        const res = tirer<Resultat>([['-', 1.6], ['0', 5], ['+', 7], ['++', 7]])
        const faute = alea() < 0.11
        const [numero, x, maniere] = tirer<[number, number, string]>([[[3, 1, 'Flottant'], 3], [[6, 4, 'Flottant sauté'], 4], [[8, 1.5, 'Smashé'], 3], [[14, 7.5, 'Flottant'], 3]])
        const vers: Position = faute ? [4.5, 19] : tirer<Position>([[[1.5, 15.5], 5], [[4.5, 16], 3], [[7.8, 15], 2]])
        const resultat: Resultat = faute ? '-' : res === '-' ? '++' : res === '0' ? '+' : '0'
        noter({ type: 'service', joueurId: `ex-a${numero}`, resultat, de: autour([x, -1], 1), vers: autour(vers, 2), maniere }, set, 0, 'eux')
        if (faute) point = true
        else {
          noter({ type: 'reception', joueurId: tirer([[j(15), 6], [j(7), 4], [j(11), 4]]), resultat: res }, set, 1)
          if (res === '-') point = false
        }
      }
      let aNous = !nousServons
      while (point === null) {
        if (aNous) {
          const res = attaquer(set)
          if (res === '++') point = true
          if (res === '-') point = false
        } else {
          const res = tirer<Resultat | 'bloc'>([['++', 5], ['+', 4], ['0', 6], ['-', 2.5], ['bloc', 2]])
          attaqueAdverse(set, res === 'bloc' ? '0' : res)
          if (res === 'bloc') {
            noter({ type: 'bloc', joueurId: tirer([[j(4), 5], [j(12), 4], [j(9), 2]]), resultat: '++' }, set, 0.5)
            point = true
          } else if (res === '-') {
            point = true
          } else {
            const qui = tirer([[j(15), 6], [j(1), 3], [j(7), 3], [j(11), 3]])
            noter({ type: 'defense', joueurId: qui, resultat: res === '++' ? '-' : res === '+' ? '0' : '+' }, set, 0.8)
            if (res === '++') point = false
          }
        }
        aNous = !aNous
      }
      if (point && !nousServons) serveur++
      nousServons = point
    }
    t += 180
  }
  return {
    id,
    version: 0,
    modifieLe: new Date().toISOString(),
    date: new Date().toISOString().slice(0, 10),
    equipe: 'Exemple Volley',
    adversaire: 'Équipe fictive',
    joueurs,
    joueursAdverses,
    actions,
    reglages: REGLAGES_DEFAUT,
    videos: [],
    compositions: { 1: joueurs.map((x) => x.id) },
  }
}
