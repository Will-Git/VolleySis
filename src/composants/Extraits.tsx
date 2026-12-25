import { useCallback, useEffect, useRef, useState } from 'react'
import { Confirmer } from './Confirmer.tsx'
import { decouper } from '../lib/decoupe.ts'
import { dateLongue, decrire, legende, nomFichier, octets, pluriel, temps } from '../lib/format.ts'
import { chrono, passage, type Action, type Match, type Partage } from '../lib/modele.ts'
import { ESSAI, partages } from '../lib/stockage.ts'
import { telecharger } from '../lib/telecharger.ts'
import type { Jouer } from './Statistiques.tsx'

export function Extraits({ match, fichier, modifier, sauver, jouer }: {
  match: Match
  fichier: File | null
  modifier: (f: (m: Match) => Match) => void
  sauver: () => Promise<void>
  jouer: Jouer
}) {
  const [travail, setTravail] = useState<{ texte: string; fraction: number } | null>(null)
  const [erreur, setErreur] = useState('')
  const [fait, setFait] = useState('')
  const arret = useRef<AbortController>(null)
  const extraits = chrono(match.actions.filter((a) => a.extrait))
  useEffect(() => () => arret.current?.abort(), [])

  /** Lance un travail long, annulable, avec une progression. */
  const lancer = async (f: (signal: AbortSignal, avancer: (texte: string, fraction: number) => void) => Promise<string>) => {
    const c = (arret.current = new AbortController())
    setErreur('')
    setFait('')
    setTravail({ texte: 'Préparation', fraction: 0 })
    try {
      setFait(await f(c.signal, (texte, fraction) => setTravail({ texte, fraction })))
    } catch (e) {
      if (!c.signal.aborted) setErreur((e as Error).message || 'La découpe a échoué.')
    } finally {
      setTravail(null)
    }
  }
  const decouperUn = (a: Action, signal: AbortSignal, progression: (x: number) => void) =>
    decouper(fichier!, [passage(a, match.reglages)], { signal, progression })

  const montage = () => lancer(async (signal, avancer) => {
    const b = await decouper(fichier!, extraits.map((a) => passage(a, match.reglages)), {
      signal,
      progression: (x) => avancer('Montage des extraits', x),
    })
    telecharger(b, `${match.date}_${match.equipe}_${match.adversaire}_extraits.mp4`)
    return `Montage prêt (${octets(b.size)}).`
  })
  const separes = () => lancer(async (signal, avancer) => {
    for (const [i, a] of extraits.entries()) {
      const b = await decouperUn(a, signal, (x) => avancer(`Extrait ${i + 1} sur ${extraits.length}`, (i + x) / extraits.length))
      telecharger(b, `${nomFichier(a, match)}.mp4`)
    }
    return `${pluriel(extraits.length, 'extrait')} dans tes téléchargements.`
  })
  const basculer = (id: string) =>
    modifier((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? { ...a, extrait: false } : a)) }))

  return (
    <div className="extraits">
      <h2>Extraits choisis</h2>
      {extraits.length === 0 ? (
        <p className="vide">Aucun extrait pour l’instant. Marque une action avec ☆ dans la saisie, ou clique sur un chiffre des statistiques puis sur « Ajouter aux extraits ».</p>
      ) : (
        <>
          <ol className="liste">
            {extraits.map((a) => (
              <li key={a.id}><div className="ligne">
                <button className="voir" onClick={() => jouer([a], legende(a, match))}>
                  <span className="t">{temps(a.t)}</span>
                  <span className="quoi">{legende(a, match)}</span>
                  <span className="score"><small>Set {a.set}</small></span>
                </button>
                <button className="discret" aria-label={`Retirer ${decrire(a)} à ${temps(a.t)}`} onClick={() => basculer(a.id)}>Retirer</button>
              </div></li>
            ))}
          </ol>
          <div className="actions">
            <button disabled={!fichier || !!travail} onClick={montage}>Télécharger en un seul montage</button>
            <button disabled={!fichier || !!travail} onClick={separes}>Télécharger un fichier par action</button>
          </div>
          {!fichier && <p className="secondaire">Ouvre la vidéo du match pour découper les extraits.</p>}
        </>
      )}
      {!ESSAI && <Partager match={match} choisis={extraits} pret={!!fichier} occupe={!!travail} sauver={sauver} lancer={lancer} decouperUn={decouperUn} />}
      {travail && (
        <div className="travail" role="status">
          <span>{travail.texte}, {Math.round(travail.fraction * 100)} %</span>
          <progress value={travail.fraction} />
          <button onClick={() => arret.current?.abort()}>Annuler</button>
        </div>
      )}
      {erreur && <p className="alerte" role="alert">{erreur}</p>}
      {fait && <p role="status">{fait}</p>}
    </div>
  )
}

function Partager({ match, choisis, pret, occupe, sauver, lancer, decouperUn }: {
  match: Match
  choisis: Action[]
  pret: boolean
  occupe: boolean
  sauver: () => Promise<void>
  lancer: (f: (signal: AbortSignal, avancer: (t: string, x: number) => void) => Promise<string>) => Promise<void>
  decouperUn: (a: Action, signal: AbortSignal, p: (x: number) => void) => Promise<Blob>
}) {
  const [avecExtraits, setAvecExtraits] = useState(false)
  const [avecNoms, setAvecNoms] = useState(true)
  const [contenu, setContenu] = useState<'equipe' | 'adversaire' | 'tout'>('equipe')
  const [jours, setJours] = useState('30')
  const [liste, setListe] = useState<Partage[]>([])
  const [copie, setCopie] = useState('')
  const [erreur, setErreur] = useState('')
  const charger = useCallback(() => partages.lister(match.id).then(setListe, (e: Error) => setErreur(e.message)), [match.id])
  useEffect(() => void charger(), [charger])
  const extraits = choisis.filter((a) => contenu === 'tout' || (contenu === 'equipe') === (a.camp === 'nous'))
  const clips = avecExtraits && extraits.length > 0

  const creer = () => lancer(async (signal, avancer) => {
    await sauver()
    const p = await partages.creer({
      matchId: match.id,
      avecNoms,
      avecEquipe: contenu !== 'adversaire',
      avecAdversaire: contenu !== 'equipe',
      extraits: clips ? extraits.map((a) => a.id) : [],
      jours: clips && jours ? Number(jours) : null,
    })
    try {
      if (clips) for (const [i, a] of extraits.entries()) {
        const b = await decouperUn(a, signal, (x) => avancer(`Extrait ${i + 1} sur ${extraits.length}`, (i + x * 0.9) / extraits.length))
        await partages.envoyerExtrait(p.id, a.id, b, signal)
      }
      signal.throwIfAborted()
      await partages.publier(p.id)
    } catch (e) {
      await partages.supprimer(p.id).catch(() => {})
      throw e
    }
    await charger()
    return 'Lien créé.'
  })
  const copier = async (id: string) => {
    await navigator.clipboard.writeText(partages.lien(id)).then(() => setCopie(id), () => setCopie(''))
  }

  return (
    <section className="partager">
      <h2>Partager l’analyse</h2>
      <fieldset disabled={occupe}>
        <label>Contenu <select value={contenu} onChange={(e) => setContenu(e.target.value as typeof contenu)}>
          <option value="equipe">Stats de {match.equipe}</option>
          <option value="adversaire">Analyse de {match.adversaire}</option>
          <option value="tout">Les deux</option>
        </select></label>
        <label><input type="radio" name="mode" checked={!clips} onChange={() => setAvecExtraits(false)} /> Statistiques seules</label>
        <label><input type="radio" name="mode" checked={clips} disabled={!extraits.length || !pret} onChange={() => setAvecExtraits(true)} /> Statistiques et {extraits.length ? pluriel(extraits.length, 'extrait') : 'extraits choisis'}</label>
        {clips && (
          <label className="retrait">Supprimer les extraits du serveur après{' '}
            <select value={jours} onChange={(e) => setJours(e.target.value)}>
              <option value="7">7 jours</option><option value="30">30 jours</option><option value="90">90 jours</option><option value="">jamais</option>
            </select>
          </label>
        )}
        <label><input type="checkbox" checked={avecNoms} onChange={(e) => setAvecNoms(e.target.checked)} /> Afficher les noms des joueuses</label>
        <p className="secondaire">Toute personne qui a le lien peut voir l’analyse. {clips && 'Vérifie que les personnes filmées sont d’accord, et leurs parents pour les mineurs.'}</p>
        <button className="principal" onClick={creer} disabled={!match.actions.length}>Créer le lien</button>
      </fieldset>
      {erreur && <p className="alerte">{erreur}</p>}
      {liste.length > 0 && (
        <ul className="liens">
          {liste.map((p) => (
            <li key={p.id}>
              <span>
                <a href={partages.lien(p.id)} target="_blank" rel="noreferrer">{p.avecExtraits ? (p.nbExtraits ? `Statistiques et ${pluriel(p.nbExtraits, 'extrait')}` : 'Statistiques, extraits expirés') : 'Statistiques seules'}</a>
                <span className="secondaire">
                  {p.avecEquipe ? (p.avecAdversaire ? 'Les deux équipes' : match.equipe) : match.adversaire}. Créé le {dateLongue(p.creeLe.slice(0, 10))}{p.avecNoms ? '' : ', sans les noms'}
                  {p.nbExtraits > 0 && `, ${octets(p.octets)}`}
                  {p.nbExtraits > 0 && p.extraitsExpirentLe && `, extraits jusqu’au ${dateLongue(p.extraitsExpirentLe.slice(0, 10))}`}
                </span>
              </span>
              <button onClick={() => copier(p.id)}>{copie === p.id ? 'Lien copié' : 'Copier le lien'}</button>
              <Confirmer texte="Supprimer" confirmation="Confirmer" faire={() => partages.supprimer(p.id).then(charger, (e: Error) => setErreur(e.message))} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
