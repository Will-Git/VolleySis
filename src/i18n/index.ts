// The English text in the code is the key. A language is one dictionary; a missing entry falls back to English.
import { fr } from './fr.ts'

/** A plain translation, or one text per plural form, in the order returned by `Intl.PluralRules`. */
export type Dictionary = Record<string, string | string[]>

/** To add a language: create its dictionary next to `fr.ts` and list it here. */
export const LANGUAGES: Record<string, { name: string; dictionary: Dictionary }> = {
  fr: { name: 'Français', dictionary: fr },
  en: { name: 'English', dictionary: {} },
}
const STORAGE_KEY = 'volleysis.language'

function detect(): string {
  // The server also imports the data model: it has no page and keeps English.
  if (typeof document === 'undefined') return 'en'
  let wanted: (string | null)[] = [...navigator.languages]
  try {
    wanted = [localStorage.getItem(STORAGE_KEY), ...wanted]
  } catch {
    // Storage is blocked: follow the browser.
  }
  return wanted.map((l) => l?.slice(0, 2).toLowerCase()).find((l) => l && l in LANGUAGES) ?? 'en'
}

export const language = detect()
if (typeof document !== 'undefined') document.documentElement.lang = language
const { dictionary } = LANGUAGES[language]
const plural = new Intl.PluralRules(language)
const FORMS = ['one', 'other']

type Params = Record<string, string | number>
const fill = (text: string, params: Params = {}) => text.replace(/\{(\w+)\}/g, (whole, name) => String(params[name] ?? whole))

/** Translates a text. `{name}` is replaced by the parameter of that name. */
export function t(text: string, params?: Params): string {
  const found = dictionary[text]
  return fill(typeof found === 'string' ? found : text, params)
}

/** Translates a text that depends on a number, available as `{n}`. */
export function tn(n: number, one: string, other: string, params?: Params): string {
  const found = dictionary[other]
  const forms = Array.isArray(found) ? found : [one, other]
  // French says « 0 extrait » where English says "0 clips": each language picks its own form.
  const form = forms[Math.max(0, FORMS.indexOf(plural.select(n)))] ?? forms[forms.length - 1]
  return fill(form, { n, ...params })
}

/** Formats a number with the decimal separator of the language. */
export const formatNumber = (n: number, digits = 0) =>
  n.toLocaleString(language, { minimumFractionDigits: digits, maximumFractionDigits: digits })

export function changeLanguage(l: string) {
  try {
    localStorage.setItem(STORAGE_KEY, l)
  } catch {
    // Storage is blocked: the choice cannot be remembered.
  }
  location.reload()
}
