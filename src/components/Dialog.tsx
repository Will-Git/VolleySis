import { useEffect, useRef, type ReactNode } from 'react'
import { t } from '../i18n/index.ts'

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const d = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!d.current!.open) d.current!.showModal()
  }, [])
  return (
    <dialog ref={d} onClose={onClose} className="small">
      <div className="dialog-head"><h2>{title}</h2><button className="quiet" onClick={() => d.current!.close()}>{t('Close')}</button></div>
      {children}
    </dialog>
  )
}
