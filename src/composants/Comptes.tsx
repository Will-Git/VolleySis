import { useCallback, useEffect, useState } from 'react'
import type { CompteResume } from '../lib/modele.ts'
import { comptes } from '../lib/stockage.ts'
import { Confirmer } from './Confirmer.tsx'

/** Réservé à l'administrateur : inviter d'autres entraîneurs. */
export function Comptes({ moi }: { moi: string }) {
  const [liste, setListe] = useState<CompteResume[]>([])
  const [lien, setLien] = useState<{ pour: string; url: string } | null>(null)
  const [erreur, setErreur] = useState('')
  const echec = (e: Error) => setErreur(e.message)
  const charger = useCallback(() => comptes.lister().then(setListe, echec), [])
  useEffect(() => void charger(), [charger])
  const inviter = (pour: string, id?: string) => comptes.inviter(id).then((url) => setLien({ pour, url }), echec)

  return (
    <details className="comptes">
      <summary>Entraîneurs ({liste.length})</summary>
      <p className="secondaire">Chaque entraîneur a son compte. Ses équipes et ses matchs ne sont visibles que par lui.</p>
      <button onClick={() => inviter('Invitation')}>Inviter un entraîneur</button>
      {lien && (
        <label className="lien">{lien.pour}, valable 7 jours et une seule fois
          <input readOnly value={lien.url} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
      <ul className="liens">
        {liste.map((c) => (
          <li key={c.id}>
            <span>{c.identifiant}{c.admin && <span className="secondaire">Administrateur</span>}</span>
            <button onClick={() => inviter(`Nouveau mot de passe pour ${c.identifiant}`, c.id)}>Nouveau mot de passe</button>
            {c.identifiant !== moi && <Confirmer texte="Supprimer" confirmation="Supprimer le compte et ses matchs" faire={() => comptes.supprimer(c.id).then(charger, echec)} />}
          </li>
        ))}
      </ul>
    </details>
  )
}
