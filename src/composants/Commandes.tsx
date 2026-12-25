export function Commandes({ titre, i, total, aller }: { titre: string; i: number; total: number; aller: (i: number) => void }) {
  return (
    <div className="commandes">
      <strong>{titre}</strong>
      <span className="secondaire">{i + 1} sur {total}</span>
      <button disabled={i === 0} onClick={() => aller(i - 1)}>Précédent</button>
      <button disabled={i >= total - 1} onClick={() => aller(i + 1)}>Suivant</button>
    </div>
  )
}
