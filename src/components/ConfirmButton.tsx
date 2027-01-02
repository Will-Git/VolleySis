import { useState } from 'react'

/** Asks for a second click before doing something that cannot be undone. */
export function ConfirmButton({ label, confirmation, onConfirm }: { label: string; confirmation: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  return armed
    ? <button className="danger" autoFocus onBlur={() => setArmed(false)} onClick={onConfirm}>{confirmation}</button>
    : <button onClick={() => setArmed(true)}>{label}</button>
}
