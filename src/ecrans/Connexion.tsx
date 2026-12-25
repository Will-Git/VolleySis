import { useEffect, useState, type FormEvent } from 'react'
import { CodeSource } from '../composants/CodeSource.tsx'
import { Logo } from '../composants/Logo.tsx'
import { comptes, session } from '../lib/stockage.ts'

export function Connexion({ reussie }: { reussie: () => void }) {
  return (
    <Formulaire bouton="Se connecter" envoyer={session.ouvrir} reussie={reussie}
      pied="Les comptes se créent sur invitation." />
  )
}

/** Création d'un compte, ou nouveau mot de passe pour un compte existant. */
export function Invitation({ jeton, reussie }: { jeton: string; reussie: () => void }) {
  const [invitation, setInvitation] = useState<{ identifiant: string | null } | null>(null)
  const [erreur, setErreur] = useState('')
  useEffect(() => void comptes.invitation(jeton).then(setInvitation, (e: Error) => setErreur(e.message)), [jeton])
  if (erreur) return <p className="centre alerte">{erreur}</p>
  if (!invitation) return null
  return (
    <Formulaire nouveau fixe={invitation.identifiant} bouton={invitation.identifiant ? 'Changer le mot de passe' : 'Créer mon compte'}
      envoyer={(i, m) => comptes.accepter(jeton, i, m)} reussie={reussie} pied="Le mot de passe contient au moins 10 caractères." />
  )
}

function Formulaire({ bouton, envoyer, reussie, pied, nouveau = false, fixe = null }: {
  bouton: string
  envoyer: (identifiant: string, motDePasse: string) => Promise<void>
  reussie: () => void
  pied: string
  nouveau?: boolean
  fixe?: string | null
}) {
  const [identifiant, setIdentifiant] = useState(fixe ?? '')
  const [mdp, setMdp] = useState('')
  const [erreur, setErreur] = useState('')
  const valider = (e: FormEvent) => {
    e.preventDefault()
    setErreur('')
    envoyer(identifiant, mdp).then(reussie, (x: Error) => setErreur(x.message))
  }
  return (
    <main className="connexion">
      <h1><Logo /></h1>
      <form onSubmit={valider}>
        <label>Identifiant<input autoComplete="username" required maxLength={60} readOnly={!!fixe} value={identifiant} onChange={(e) => setIdentifiant(e.target.value)} /></label>
        <label>Mot de passe<input type="password" autoComplete={nouveau ? 'new-password' : 'current-password'} minLength={nouveau ? 10 : undefined} required value={mdp} onChange={(e) => setMdp(e.target.value)} /></label>
        {erreur && <p className="alerte" role="alert">{erreur}</p>}
        <button className="principal">{bouton}</button>
        <p className="secondaire">{pied}</p>
      </form>
      <CodeSource />
    </main>
  )
}
