import type { Resultat } from '../lib/modele.ts'

/** Du rouge pâle au jaune : raté, neutre, bon, gagnant. */
export const niveau = (r: Resultat) => (r === '++' ? 'n4' : ['+', 'M+', 'P+'].includes(r) ? 'n3' : r === '0' ? 'n2' : 'n1')
export const signe = (r: Resultat) => r.replace('-', '−')
export const Pastille = ({ code }: { code: Resultat }) => <i className={`pastille ${niveau(code)}`} aria-hidden>{signe(code)}</i>
