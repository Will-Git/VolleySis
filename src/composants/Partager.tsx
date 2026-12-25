import { useCallback, useEffect, useState } from 'react'
import { dateLongue, octets, pluriel } from '../lib/format.ts'
import type { Action, LienEquipe, Match, Partage } from '../lib/modele.ts'
import { liens, partages } from '../lib/stockage.ts'
import { Confirmer } from './Confirmer.tsx'

export function Partager({ match, choisis, fichierDe, occupe, sauver, lancer, decouperUn }: {
  match: Match
  choisis: Action[]
  fichierDe: (a: Action) => File | undefined
  occupe: boolean
  sauver: () => Promise<void>
  lancer: (f: (signal: AbortSignal, avancer: (t: string, x: number) => void) => Promise<string>) => Promise<void>
  decouperUn: (a: Action, signal: AbortSignal, p: (x: number) => void) => Promise<Blob>
}) {
  const [pour, setPour] = useState<'equipe' | 'match'>('equipe')
  const [sansExtraits, setSansExtraits] = useState(false)
  const [avecNoms, setAvecNoms] = useState(true)
  const [contenu, setContenu] = useState<'equipe' | 'adversaire' | 'tout'>('equipe')
  const [jours, setJours] = useState('90')
  const [liste, setListe] = useState<Partage[]>([])
  const [lien, setLien] = useState<LienEquipe | null>(null)
  const [erreur, setErreur] = useState('')
  const echec = (e: Error) => setErreur(e.message)
  const charger = useCallback(async () => {
    try {
      const [l, e] = await Promise.all([partages.lister(match.id), liens.lire(match.equipe)])
      setListe(l)
      setLien(e)
    } catch (e) {
      echec(e as Error)
    }
  }, [match.id, match.equipe])
  useEffect(() => void charger(), [charger])

  const pourEquipe = pour === 'equipe'
  const publie = liste.find((p) => p.pourEquipe)
  const seuls = liste.filter((p) => !p.pourEquipe)
  const vu = pourEquipe ? 'equipe' : contenu
  // Chaque joueuse retrouve ses propres extraits : un point sans joueuse n'apparaîtrait nulle part.
  const extraits = choisis.filter((a) => (a.camp === 'eux' ? vu !== 'equipe' : vu !== 'adversaire' && a.joueurId))
  const pret = extraits.every(fichierDe)
  // Sans la vidéo, une mise à jour garde les extraits déjà envoyés.
  const possible = extraits.length > 0 && (pret || (pourEquipe && !!publie?.nbExtraits))
  const clips = possible && !sansExtraits

  const creer = () => lancer(async (signal, avancer) => {
    await sauver()
    const p = await partages.creer({
      matchId: match.id,
      pourEquipe,
      avecNoms,
      avecEquipe: vu !== 'adversaire',
      avecAdversaire: vu !== 'equipe',
      extraits: clips ? extraits.map((a) => a.id) : [],
      jours: clips && jours ? Number(jours) : null,
    })
    try {
      const aEnvoyer = extraits.filter((a) => p.manquants.includes(a.id))
      if (!aEnvoyer.every(fichierDe)) throw new Error(`Ouvre la vidéo du match pour découper ${aEnvoyer.length > 1 ? `les ${aEnvoyer.length} nouveaux extraits` : 'le nouvel extrait'}.`)
      for (const [i, a] of aEnvoyer.entries()) {
        const b = await decouperUn(a, signal, (x) => avancer(`Extrait ${i + 1} sur ${aEnvoyer.length}`, (i + x * 0.9) / aEnvoyer.length))
        await partages.envoyerExtrait(p.id, a.id, b, signal)
      }
      signal.throwIfAborted()
      await partages.publier(p.id)
    } catch (e) {
      await partages.supprimer(p.id).catch(() => {})
      throw e
    }
    await charger()
    return pourEquipe ? 'Match publié pour les joueuses.' : 'Lien créé.'
  })
  const retirer = (p: Partage) => partages.supprimer(p.id).then(charger, echec)
  const detail = (p: Partage) => [
    p.avecExtraits ? (p.nbExtraits ? `Statistiques et ${pluriel(p.nbExtraits, 'extrait')} (${octets(p.octets)})` : 'Statistiques, extraits expirés') : 'Statistiques seules',
    ...(p.avecNoms ? [] : ['sans les noms']),
    ...(p.nbExtraits && p.extraitsExpirentLe ? [`extraits jusqu’au ${dateLongue(p.extraitsExpirentLe.slice(0, 10))}`] : []),
  ].join(', ')

  return (
    <section className="partager">
      <h2>Partager</h2>
      {lien && <GererLien key={lien.id + lien.code} lien={lien} change={setLien} echec={echec} />}
      {!lien && publie && <p>Le lien des joueuses est désactivé. <button onClick={() => liens.creer(match.equipe).then(setLien, echec)}>Créer un nouveau lien</button></p>}
      <fieldset disabled={occupe}>
        <div className="onglets" role="group" aria-label="Choisir le partage">
          <button aria-pressed={pourEquipe} onClick={() => setPour('equipe')}>Pour les joueuses</button>
          <button aria-pressed={!pourEquipe} onClick={() => setPour('match')}>Lien vers ce match seul</button>
        </div>
        {pourEquipe
          ? <p className="secondaire">Un seul lien pour toute la saison, avec les matchs que tu publies. Chaque joueuse choisit son nom pour voir ses stats et ses extraits, ou regarde les stats de l’équipe. L’analyse de l’adversaire n’y figure jamais.</p>
          : <label>Contenu <select value={contenu} onChange={(e) => setContenu(e.target.value as typeof contenu)}>
              <option value="equipe">Stats de {match.equipe}</option>
              <option value="adversaire">Analyse de {match.adversaire}</option>
              <option value="tout">Les deux</option>
            </select></label>}
        <div className="rangee">
          <label><input type="radio" name="mode" checked={clips} disabled={!possible} onChange={() => setSansExtraits(false)} /> Statistiques et {extraits.length ? pluriel(extraits.length, 'extrait') : 'extraits choisis'}</label>
          <label><input type="radio" name="mode" checked={!clips} onChange={() => setSansExtraits(true)} /> Statistiques seules</label>
        </div>
        <div className="rangee">
          <label><input type="checkbox" checked={avecNoms} onChange={(e) => setAvecNoms(e.target.checked)} /> Afficher les noms des joueuses</label>
          {clips && (
            <label>Extraits gardés{' '}
              <select value={jours} onChange={(e) => setJours(e.target.value)}>
                <option value="7">7 jours</option><option value="30">30 jours</option><option value="90">90 jours</option><option value="">sans limite</option>
              </select>
            </label>
          )}
        </div>
        <p className="secondaire">Toute personne qui a le lien peut ouvrir la page. {clips && 'Vérifie que les personnes filmées sont d’accord, et leurs parents pour les mineurs.'}</p>
        <button className="principal" onClick={creer} disabled={!match.actions.length}>{pourEquipe ? (publie ? 'Mettre à jour pour les joueuses' : 'Publier pour les joueuses') : 'Créer le lien'}</button>
      </fieldset>
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
      {pourEquipe && publie && (
        <ul className="liens"><li>
          <span>
            <strong>Publié le {dateLongue(publie.creeLe.slice(0, 10))}{publie.versionMatch < match.version && ', modifié depuis'}</strong>
            <span className="secondaire">{detail(publie)}</span>
          </span>
          <Confirmer texte="Retirer ce match" confirmation="Confirmer" faire={() => retirer(publie)} />
        </li></ul>
      )}
      {!pourEquipe && seuls.length > 0 && (
        <ul className="liens">
          {seuls.map((p) => (
            <li key={p.id}>
              <span>
                <a href={partages.lien(p.id)} target="_blank" rel="noreferrer">{p.avecEquipe ? (p.avecAdversaire ? 'Les deux équipes' : match.equipe) : match.adversaire}, {dateLongue(p.creeLe.slice(0, 10))}</a>
                <span className="secondaire">{detail(p)}</span>
              </span>
              <Copier texte={partages.lien(p.id)} />
              <Confirmer texte="Supprimer" confirmation="Confirmer" faire={() => retirer(p)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Copier({ texte }: { texte: string }) {
  const [copie, setCopie] = useState(false)
  return <button onClick={() => navigator.clipboard.writeText(texte).then(() => setCopie(true), () => setCopie(false))}>{copie ? 'Lien copié' : 'Copier le lien'}</button>
}

function GererLien({ lien, change, echec }: { lien: LienEquipe; change: (l: LienEquipe | null) => void; echec: (e: Error) => void }) {
  const [code, setCode] = useState(lien.code)
  return (
    <div className="lien-equipe">
      <div className="actions">
        <a href={liens.adresse(lien.id)} target="_blank" rel="noreferrer"><strong>Lien des joueuses de {lien.equipe}</strong></a>
        <Copier texte={liens.adresse(lien.id)} />
        <Confirmer texte="Désactiver" confirmation="Couper l’accès à ce lien" faire={() => liens.desactiver(lien.id).then(() => change(null), echec)} />
      </div>
      <form className="actions" onSubmit={(e) => {
        e.preventDefault()
        liens.changerCode(lien.id, code).then(change, echec)
      }}>
        <label>Code d’accès <input value={code} placeholder="Aucun" minLength={4} maxLength={40} autoComplete="off" onChange={(e) => setCode(e.target.value)} /></label>
        {code.trim() !== lien.code && <button>{code.trim() ? 'Enregistrer le code' : 'Retirer le code'}</button>}
      </form>
    </div>
  )
}
