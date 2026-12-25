import { useLayoutEffect, useRef, type ReactNode } from 'react'

const MIN = 0.62
const MAX = 1.5

/** Agrandit ou réduit son contenu pour qu'il remplisse la place disponible sans défiler. En dessous de 62 %, il défile. */
export function Ajuster({ children }: { children: ReactNode }) {
  const cadre = useRef<HTMLDivElement>(null)
  const contenu = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const [c, x] = [cadre.current!, contenu.current!]
    const ajuster = () => {
      if (!c.clientWidth || !c.clientHeight) return
      x.style.zoom = '1'
      x.style.width = 'max-content'
      const facteur = Math.min(c.clientWidth / x.offsetWidth, c.clientHeight / x.offsetHeight, MAX)
      x.style.width = ''
      x.style.zoom = String(Math.max(MIN, Math.floor(facteur * 100) / 100))
    }
    ajuster()
    const o = new ResizeObserver(ajuster)
    o.observe(c)
    document.fonts.ready.then(ajuster)
    return () => o.disconnect()
  })

  return <div className="ajuster" ref={cadre}><div ref={contenu}>{children}</div></div>
}

/** Vrai quand l'élément est trop étroit pour un grand tableau, par exemple sur un téléphone. */
export function mesurerEtroit(el: HTMLElement | null, dire: (etroit: boolean) => void) {
  if (!el) return
  const o = new ResizeObserver(() => el.clientWidth && dire(el.clientWidth < 620))
  o.observe(el)
  return () => o.disconnect()
}
