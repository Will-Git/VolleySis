import { useEffect, useRef, useState } from 'react'
import { CodeSource } from '../composants/CodeSource.tsx'
import { Comptes } from '../composants/Comptes.tsx'
import { FormMatch } from '../composants/FormMatch.tsx'
import { Logo } from '../composants/Logo.tsx'
import { matchExemple } from '../lib/exemple.ts'
import { dateLongue, pluriel } from '../lib/format.ts'
import { REGLAGES_DEFAUT, setsGagnes, validerMatch, type Match, type ResumeMatch } from '../lib/modele.ts'
import { ESSAI, matchs } from '../lib/stockage.ts'

export function Accueil({ identifiant, admin, deconnecter }: { identifiant: string; admin: boolean; deconnecter: () => void }) {
  const [liste, setListe] = useState<ResumeMatch[] | null>(null)
  const [nouveau, setNouveau] = useState<Match | null>(null)
  const [erreur, setErreur] = useState('')
  const fichier = useRef<HTMLInputElement>(null)

  useEffect(() => {
    document.title = 'VolleySis'
    matchs.lister().then(
      (l) => setListe(l.sort((a, b) => b.date.localeCompare(a.date) || b.modifieLe.localeCompare(a.modifieLe))),
      (e: Error) => setErreur(e.message),
    )
  }, [])

  const creer = async (m: Match) => {
    try {
      await matchs.enregistrer(m)
      location.hash = `#/match/${m.id}`
    } catch (e) {
      setErreur((e as Error).message)
    }
  }
  // Le dernier match de chaque équipe sert de modèle pour l'effectif et les réglages.
  const modeles = [...new Map((liste ?? []).filter((m) => m.adversaire !== 'Équipe fictive').reverse().map((m) => [m.equipe, m.id]))].reverse()
  const preparer = async () => {
    const dernier = modeles[0] ? await matchs.lire(modeles[0][1]).catch(() => null) : null
    setNouveau({
      id: crypto.randomUUID(),
      version: 0,
      modifieLe: '',
      date: new Date().toLocaleDateString('sv-SE'),
      equipe: dernier?.equipe ?? '',
      adversaire: '',
      joueurs: dernier?.joueurs ?? [],
      joueursAdverses: [],
      actions: [],
      reglages: dernier?.reglages ?? REGLAGES_DEFAUT,
      video: null,
    })
  }
  const importer = async (f: File) => {
    setErreur('')
    try {
      const m = validerMatch(JSON.parse(await f.text()))
      await creer({ ...m, id: crypto.randomUUID(), version: 0 })
    } catch (e) {
      setErreur(e instanceof SyntaxError ? 'Ce fichier n’est pas un export Volleysis.' : (e as Error).message)
    }
  }

  return (
    <main className="accueil">
      <header className="entete">
        <h1><Logo /></h1>
        {!ESSAI && <div className="actions"><span className="secondaire">{identifiant}</span><button className="discret" onClick={deconnecter}>Se déconnecter</button></div>}
      </header>
      {ESSAI && (
        <p className="note">
          Version d’essai : les matchs restent dans ce navigateur. Exporte-les pour les retrouver ailleurs. Le partage par lien arrive avec la version installée sur ton serveur.
        </p>
      )}
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
      <div className="actions">
        <button className="principal" onClick={preparer} disabled={!liste}>Nouveau match</button>
        <button onClick={() => fichier.current!.click()}>Importer un match</button>
        <button onClick={() => creer(matchExemple(crypto.randomUUID()))}>Voir un match d’exemple</button>
        <input ref={fichier} type="file" accept=".json,application/json" hidden onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) importer(f)
        }} />
      </div>
      {liste?.length === 0 && (
        <p className="vide">Aucun match pour l’instant. Crée ton premier match, puis ouvre sa vidéo pour noter les actions.</p>
      )}
      <ul className="matchs">
        {liste?.map((m) => (
            <li key={m.id}>
              <a href={`#/match/${m.id}`}>
                <span className="affiche">
                  <strong>{m.equipe} – {m.adversaire}</strong>
                  <span className="secondaire">{dateLongue(m.date)}, {pluriel(m.nbActions, 'action')}</span>
                </span>
                {m.sets.length > 0 && (
                  <span className="resultat">
                    <b className="grand">{setsGagnes(m.sets)}</b>
                    <span className="secondaire">{m.sets.map((s) => `${s.nous}-${s.eux}`).join('  ')}</span>
                  </span>
                )}
              </a>
            </li>
        ))}
      </ul>
      {admin && <Comptes moi={identifiant} />}
      <CodeSource />
      {nouveau && <FormMatch titre="Nouveau match" match={nouveau} modeles={modeles} valider={creer} fermer={() => setNouveau(null)} />}
    </main>
  )
}
