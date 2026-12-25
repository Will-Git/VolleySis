import { useLayoutEffect, useRef, type ReactNode } from 'react'

const MIN = 0.62
const MAX = 1.5

/** Enlarges or shrinks its content to fill the available space without scrolling. Below 62 %, it scrolls. */
export function FitToSpace({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const [f, c] = [frame.current!, content.current!]
    const fit = () => {
      if (!f.clientWidth || !f.clientHeight) return
      c.style.zoom = '1'
      c.style.width = 'max-content'
      const factor = Math.min(f.clientWidth / c.offsetWidth, f.clientHeight / c.offsetHeight, MAX)
      c.style.width = ''
      c.style.zoom = String(Math.max(MIN, Math.floor(factor * 100) / 100))
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(f)
    document.fonts.ready.then(fit)
    return () => o.disconnect()
  })

  return <div className="fit" ref={frame}><div ref={content}>{children}</div></div>
}

/** Tells whether the element is too narrow for a large table, on a phone for example. */
export function watchNarrow(el: HTMLElement | null, tell: (narrow: boolean) => void) {
  if (!el) return
  const o = new ResizeObserver(() => el.clientWidth && tell(el.clientWidth < 620))
  o.observe(el)
  return () => o.disconnect()
}
