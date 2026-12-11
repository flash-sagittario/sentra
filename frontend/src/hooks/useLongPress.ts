import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

const LONG_PRESS_MS = 450

// Press and hold on touch screens. Spread the result on a list container. Holding an element
// marked data-hold clicks the [data-dots] button inside it, which opens that item's menu.
export default function useLongPress() {
  const timer = useRef<number | undefined>(undefined)
  const fired = useRef(false)
  const start = useRef({ x: 0, y: 0 })

  function cancel() {
    window.clearTimeout(timer.current)
    timer.current = undefined
  }

  useEffect(() => {
    document.addEventListener('scroll', cancel, true)
    return () => {
      document.removeEventListener('scroll', cancel, true)
      cancel()
    }
  }, [])

  // Lifting the finger sends a click, which would open the chat or close the menu: swallow it once.
  function end() {
    cancel()
    if (!fired.current) return
    fired.current = false
    const swallow = (e: Event) => {
      e.stopPropagation()
      e.preventDefault()
    }
    window.addEventListener('click', swallow, true)
    window.setTimeout(() => window.removeEventListener('click', swallow, true), 350)
  }

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      fired.current = false
      cancel()
      if (!window.matchMedia('(hover: none)').matches) return
      const dots = (e.target as HTMLElement).closest('[data-hold]')?.querySelector<HTMLElement>('[data-dots]')
      if (!dots) return
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = window.setTimeout(() => {
        fired.current = true
        if ('vibrate' in navigator) navigator.vibrate(10)
        dots.click()
      }, LONG_PRESS_MS)
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) cancel()
    },
    onPointerUp: end,
    onPointerCancel: end,
    onContextMenu(e: MouseEvent<HTMLElement>) {
      if (window.matchMedia('(hover: none)').matches && (e.target as HTMLElement).closest('[data-hold]')) e.preventDefault()
    },
  }
}
