import { useCallback, useEffect, useState } from 'react'
import { t } from '../i18n/index.ts'
import type { AccountSummary } from '../lib/model.ts'
import { accounts } from '../lib/storage.ts'
import { ConfirmButton } from './ConfirmButton.tsx'

/** For the administrator only: invite other coaches. */
export function Accounts({ me }: { me: string }) {
  const [list, setList] = useState<AccountSummary[]>([])
  const [link, setLink] = useState<{ title: string; url: string } | null>(null)
  const [error, setError] = useState('')
  const fail = (e: Error) => setError(t(e.message))
  const load = useCallback(() => accounts.list().then(setList, fail), [])
  useEffect(() => void load(), [load])
  const invite = (title: string, id?: string) => accounts.invite(id).then((url) => setLink({ title, url }), fail)

  return (
    <details className="accounts">
      <summary>{t('Coaches ({n})', { n: list.length })}</summary>
      <p className="muted">{t('Each coach has an account. Nobody else can see their teams and matches.')}</p>
      <button onClick={() => invite(t('Invitation'))}>{t('Invite a coach')}</button>
      {link && (
        <label className="invitation-link">{t('{title}, valid once, for 7 days', { title: link.title })}
          <input readOnly value={link.url} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <ul className="links">
        {list.map((a) => (
          <li key={a.id}>
            <span>{a.username}{a.admin && <span className="muted">{t('Administrator')}</span>}</span>
            <button onClick={() => invite(t('New password for {name}', { name: a.username }), a.id)}>{t('New password')}</button>
            {a.username !== me && <ConfirmButton label={t('Delete')} confirmation={t('Delete the account and its matches')} onConfirm={() => accounts.remove(a.id).then(load, fail)} />}
          </li>
        ))}
      </ul>
    </details>
  )
}
