import { t } from '../i18n/index.ts'
import type { Result } from '../lib/model.ts'

/** From pale red to yellow: failed, neutral, good, winning. */
export const level = (r: Result) => (r === '++' ? 'n4' : ['+', 'B+', 'H+'].includes(r) ? 'n3' : r === '0' ? 'n2' : 'n1')
/** Setting codes use the initials of each language. */
export const symbol = (r: Result) => t(r).replace('-', '−')
export const ResultBadge = ({ code }: { code: Result }) => <i className={`badge ${level(code)}`} aria-hidden>{symbol(code)}</i>
