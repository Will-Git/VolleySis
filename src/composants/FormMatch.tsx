import { useEffect, useRef, useState, type FormEvent } from 'react'
import { lireEffectifs } from '../lib/effectif.ts'
import { POSTES, type Joueur, type Match } from '../lib/modele.ts'
import { matchs } from '../lib/stockage.ts'

type Ligne = Omit<Joueur, 'numero'> & { numero: string }
const ligneVide = (): Ligne => ({ id: crypto.randomUUID(), numero: '', nom: '', poste: '' })

export function FormMatch({ titre, match, modeles = [], valider, fermer }: {
  titre: string
  match: Match
  /** Équipes déjà saisies, avec le match qui sert de modèle. */
  modeles?: [equipe: string, matchId: string][]
  valider: (m: Match) => void
  fermer: () => void
}) {
  const dialogue = useRef<HTMLDialogElement>(null)
  const [m, setM] = useState(match)
  const enLignes = (l: Joueur[]) => (l.length ? l.map((j): Ligne => ({ ...j, numero: String(j.numero) })) : Array.from({ length: 7 }, ligneVide))
  const [lignes, setLignes] = useState(() => enLignes(match.joueurs))
  const [importees, setImportees] = useState<{ equipe: string; joueurs: Joueur[] }[]>([])
  const [erreur, setErreur] = useState('')
  useEffect(() => dialogue.current!.showModal(), [])

  const utilises = new Set(match.actions.flatMap((a) => [a.joueurId, a.sortante]))
  const changer = (id: string, p: Partial<Ligne>) => setLignes((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const nombre = (cle: 'pointsSet' | 'pointsDernierSet' | 'setsMax' | 'avant' | 'apres', libelle: string, min: number, max: number) => (
    <label>
      {libelle}
      <input type="number" required min={min} max={max} value={m.reglages[cle]}
        onChange={(e) => setM({ ...m, reglages: { ...m.reglages, [cle]: e.target.valueAsNumber } })} />
    </label>
  )

  const reprendre = (id: string) =>
    matchs.lire(id).then(
      (x) => {
        setM({ ...m, equipe: x.equipe, reglages: x.reglages })
        setLignes(enLignes(x.joueurs))
      },
      (x: Error) => setErreur(x.message),
    )
  const prendre = (x: { equipe: string; joueurs: Joueur[] }) => {
    setLignes(enLignes(x.joueurs))
    setImportees([])
  }
  const importer = async (f: File) => {
    setErreur('')
    try {
      const l = lireEffectifs(JSON.parse(await f.text()))
      if (l.length === 1) prendre(l[0])
      else setImportees(l)
    } catch {
      setErreur('Aucun effectif trouvé dans ce fichier.')
    }
  }

  const envoyer = (e: FormEvent) => {
    e.preventDefault()
    const pleines = lignes.filter((l) => l.numero !== '' || l.nom.trim())
    if (!pleines.length) return setErreur('Ajoute au moins une joueuse.')
    if (pleines.some((l) => l.numero === '')) return setErreur('Chaque joueuse a besoin d’un numéro : il sert à la saisie.')
    const numeros = pleines.map((l) => Number(l.numero))
    const double = numeros.find((n, i) => numeros.indexOf(n) !== i)
    if (double !== undefined) return setErreur(`Le numéro ${double} est utilisé deux fois.`)
    const restantes = new Set(pleines.map((l) => l.id))
    const compositions = m.compositions && Object.fromEntries(Object.entries(m.compositions).map(([s, l]) => [s, l.filter((j) => restantes.has(j))]))
    valider({
      ...m,
      ...(compositions && { compositions }),
      equipe: m.equipe.trim(),
      adversaire: m.adversaire.trim(),
      joueurs: pleines.map((l) => ({ ...l, nom: l.nom.trim(), numero: Number(l.numero) })),
    })
  }

  return (
    <dialog ref={dialogue} onClose={fermer} className="formulaire">
      <form onSubmit={envoyer}>
        <h2>{titre}</h2>
        <div className="champs">
          <label>Mon équipe<input required maxLength={100} value={m.equipe} onChange={(e) => setM({ ...m, equipe: e.target.value })} /></label>
          <label>Adversaire<input required maxLength={100} value={m.adversaire} onChange={(e) => setM({ ...m, adversaire: e.target.value })} /></label>
          <label>Date<input type="date" required value={m.date} onChange={(e) => setM({ ...m, date: e.target.value })} /></label>
        </div>
        <div className="tete-saisie">
          <h3>Joueuses</h3>
          {modeles.length > 1 && modeles.map(([nom, id]) => <button key={id} type="button" onClick={() => reprendre(id)}>Reprendre {nom}</button>)}
          {match.actions.length === 0 && <label className="bouton">Importer un effectif<input type="file" accept=".json,application/json" onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) importer(f)
          }} /></label>}
          {importees.map((x) => <button key={x.equipe} type="button" className="principal" onClick={() => prendre(x)}>{x.equipe} ({x.joueurs.length})</button>)}
        </div>
        <div className="effectif">
          {lignes.map((l, i) => (
            <div key={l.id} className="ligne-joueur">
              <input aria-label={`Numéro, ligne ${i + 1}`} placeholder="N°" type="number" min={0} max={99} value={l.numero} onChange={(e) => changer(l.id, { numero: e.target.value })} />
              <input aria-label={`Nom, ligne ${i + 1}`} placeholder="Nom" maxLength={60} value={l.nom} onChange={(e) => changer(l.id, { nom: e.target.value })} />
              <select aria-label={`Poste, ligne ${i + 1}`} value={l.poste} onChange={(e) => changer(l.id, { poste: e.target.value })}>
                <option value="">Poste</option>
                {POSTES.map((p) => <option key={p}>{p}</option>)}
              </select>
              <button type="button" className="discret" disabled={utilises.has(l.id)}
                title={utilises.has(l.id) ? 'Cette joueuse a des actions dans ce match' : 'Retirer cette joueuse'}
                aria-label={`Retirer la ligne ${i + 1}`} onClick={() => setLignes((x) => x.filter((y) => y.id !== l.id))}>×</button>
            </div>
          ))}
          <button type="button" onClick={() => setLignes((l) => [...l, ligneVide()])}>Ajouter une joueuse</button>
        </div>
        <details>
          <summary>Format du match et durée des extraits</summary>
          <div className="champs">
            {nombre('pointsSet', 'Points par set', 1, 99)}
            {nombre('pointsDernierSet', 'Points au dernier set', 1, 99)}
            {nombre('setsMax', 'Nombre de sets maximum', 1, 9)}
            {nombre('avant', 'Secondes avant l’action', 0, 60)}
            {nombre('apres', 'Secondes après l’action', 1, 60)}
          </div>
        </details>
        {erreur && <p className="alerte" role="alert">{erreur}</p>}
        <div className="actions">
          <button className="principal">Enregistrer</button>
          <button type="button" onClick={() => dialogue.current!.close()}>Annuler</button>
        </div>
      </form>
    </dialog>
  )
}
