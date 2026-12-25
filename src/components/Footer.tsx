import { LANGUAGES, changeLanguage, language, t } from '../i18n/index.ts'

/** The AGPL asks to offer the source code to everyone using the application online. */
const SOURCE_URL = 'https://github.com/will-git/volleysis'

export const Footer = () => (
  <footer className="muted">
    <span>{t('VolleySis is free software.')} <a href={SOURCE_URL} target="_blank" rel="noreferrer">{t('Source code')}</a></span>
    <select aria-label={t('Language')} value={language} onChange={(e) => changeLanguage(e.target.value)}>
      {Object.entries(LANGUAGES).map(([code, l]) => <option key={code} value={code}>{l.name}</option>)}
    </select>
  </footer>
)
