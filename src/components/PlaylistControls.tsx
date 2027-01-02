import { t } from '../i18n/index.ts'

export function PlaylistControls({ title, i, total, goTo }: { title: string; i: number; total: number; goTo: (i: number) => void }) {
  return (
    <div className="playlist-controls">
      <strong>{title}</strong>
      <span className="muted">{t('{i} of {total}', { i: i + 1, total })}</span>
      <button disabled={i === 0} onClick={() => goTo(i - 1)}>{t('Previous')}</button>
      <button disabled={i >= total - 1} onClick={() => goTo(i + 1)}>{t('Next')}</button>
    </div>
  )
}
