import { useEffect, useRef, type ReactNode } from 'react'

export function Dialogue({ titre, fermer, children }: { titre: string; fermer: () => void; children: ReactNode }) {
  const d = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!d.current!.open) d.current!.showModal()
  }, [])
  return (
    <dialog ref={d} onClose={fermer} className="petit">
      <div className="tete-dialogue"><h2>{titre}</h2><button className="discret" onClick={() => d.current!.close()}>Fermer</button></div>
      {children}
    </dialog>
  )
}
