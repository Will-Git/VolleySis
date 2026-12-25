import { useEffect, useState, type FormEvent } from 'react'
import { Footer } from '../components/Footer.tsx'
import { Logo } from '../components/Logo.tsx'
import { t } from '../i18n/index.ts'
import { accounts, session } from '../lib/storage.ts'

export function SignInPage({ onSuccess }: { onSuccess: () => void }) {
  return <CredentialsForm button={t('Sign in')} send={session.open} onSuccess={onSuccess} note={t('Accounts are created by invitation.')} />
}

/** Creates an account, or sets a new password for an existing one. */
export function InvitationPage({ token, onSuccess }: { token: string; onSuccess: () => void }) {
  const [invitation, setInvitation] = useState<{ username: string | null } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => void accounts.invitation(token).then(setInvitation, (e: Error) => setError(t(e.message))), [token])
  if (error) return <p className="centered alert">{error}</p>
  if (!invitation) return null
  return (
    <CredentialsForm isNew fixed={invitation.username} button={invitation.username ? t('Change the password') : t('Create my account')}
      send={(u, p) => accounts.accept(token, u, p)} onSuccess={onSuccess} note={t('The password has at least 10 characters.')} />
  )
}

function CredentialsForm({ button, send, onSuccess, note, isNew = false, fixed = null }: {
  button: string
  send: (username: string, password: string) => Promise<void>
  onSuccess: () => void
  note: string
  isNew?: boolean
  fixed?: string | null
}) {
  const [username, setUsername] = useState(fixed ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError('')
    send(username, password).then(onSuccess, (x: Error) => setError(t(x.message)))
  }
  return (
    <main className="sign-in">
      <h1><Logo /></h1>
      <form onSubmit={submit}>
        <label>{t('Username')}<input autoComplete="username" required maxLength={60} readOnly={!!fixed} value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>{t('Password')}<input type="password" autoComplete={isNew ? 'new-password' : 'current-password'} minLength={isNew ? 10 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="primary">{button}</button>
        <p className="muted">{note}</p>
      </form>
      <Footer />
    </main>
  )
}
