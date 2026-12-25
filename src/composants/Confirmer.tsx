import { useState } from 'react'

export function Confirmer({ texte, confirmation, faire }: { texte: string; confirmation: string; faire: () => void }) {
  const [arme, setArme] = useState(false)
  return arme
    ? <button className="danger" autoFocus onBlur={() => setArme(false)} onClick={faire}>{confirmation}</button>
    : <button onClick={() => setArme(true)}>{texte}</button>
}
