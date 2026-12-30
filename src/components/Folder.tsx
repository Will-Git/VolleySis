import { useState, useSyncExternalStore } from 'react'
import { t, tn } from '../i18n/index.ts'
import { library } from '../lib/storage.ts'

export const useFolder = () => useSyncExternalStore(library.subscribe, library.status)

/** Asks for the folder, or shows where the matches are. */
export function FolderNote({ onChange }: { onChange?: () => void }) {
  const { state, name, unreadable } = useFolder()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<boolean>) => {
    setError('')
    setBusy(true)
    try {
      if (await f()) onChange?.()
    } catch (e) {
      setError(t((e as Error).message))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={`folder is-${state}`}>
      <p>
        {state === 'unsupported' && t('This browser cannot save to a folder: the matches stay in it. Use Chrome or Edge on a computer, or export each match from its menu.')}
        {state === 'none' && t('The matches are only in this browser for now. Choose a folder on your computer: matches and clips are saved there, and can be opened again from it.')}
        {state === 'locked' && t('Your matches are in the folder “{name}”. The browser asks for your agreement to open it again.', { name })}
        {state === 'failed' && t('The folder “{name}” cannot be reached. Your changes are kept in this browser until it is opened again.', { name })}
        {state === 'open' && <>{t('Saved in the folder “{name}”.', { name })}{unreadable.length > 0 && <span className="alert"> {tn(unreadable.length, '{n} match cannot be read: {names}.', '{n} matches cannot be read: {names}.', { names: unreadable.join(', ') })}</span>}</>}
      </p>
      {(state === 'locked' || state === 'failed') && <button className="primary" disabled={busy} onClick={() => run(library.unlock)}>{t('Open the folder')}</button>}
      {state !== 'unsupported' && <button className={state === 'none' ? 'primary' : 'quiet'} disabled={busy} onClick={() => run(library.choose)}>{state === 'none' ? t('Choose the folder') : t('Change folder')}</button>}
      {error && <p className="alert" role="alert">{error}</p>}
    </div>
  )
}
