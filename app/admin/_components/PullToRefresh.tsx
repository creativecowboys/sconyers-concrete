'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

const TRIGGER = 70 // px of pull (after damping) that refreshes
const MAX = 110

/**
 * Pull down from the top of the page to refresh, on phones (Dave, Dec 17:
 * "on mobile, can you do refresh as a pull down?"). The site turns off the
 * browser's own overscroll, and a home-screen app has none, so this does it:
 * touch only, starts only with the page scrolled to the very top and no
 * pop-up open, and reloads the page's data in place (forms and scroll stay).
 */
export default function PullToRefresh() {
  const router = useRouter()
  const [pull, setPull] = useState(0)
  const [refreshing, startRefresh] = useTransition()
  const start = useRef<number | null>(null)
  const current = useRef(0)

  useEffect(() => {
    function scrolledInside(el: EventTarget | null) {
      for (let node = el as HTMLElement | null; node && node !== document.body; node = node.parentElement) {
        if (node.scrollTop > 0) return true
      }
      return false
    }
    function onStart(e: TouchEvent) {
      if (e.touches.length !== 1 || window.scrollY > 0) return
      if (document.querySelector('dialog[open]') || scrolledInside(e.target)) return
      start.current = e.touches[0].clientY
      current.current = 0
    }
    function onMove(e: TouchEvent) {
      if (start.current === null) return
      if (window.scrollY > 0) {
        start.current = null
        current.current = 0
        setPull(0)
        return
      }
      const dy = e.touches[0].clientY - start.current
      const damped = dy > 0 ? Math.min(MAX, dy * 0.5) : 0
      current.current = damped
      setPull(damped)
    }
    function onEnd() {
      if (start.current === null) return
      start.current = null
      const go = current.current >= TRIGGER
      current.current = 0
      setPull(0)
      if (go) startRefresh(() => router.refresh())
    }
    window.addEventListener('touchstart', onStart, { passive: true })
    window.addEventListener('touchmove', onMove, { passive: true })
    window.addEventListener('touchend', onEnd)
    window.addEventListener('touchcancel', onEnd)
    return () => {
      window.removeEventListener('touchstart', onStart)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onEnd)
      window.removeEventListener('touchcancel', onEnd)
    }
  }, [router])

  if (pull === 0 && !refreshing) return null
  const ready = pull >= TRIGGER
  const shown = refreshing ? TRIGGER : pull
  return (
    <div
      className={`adm-ptr${refreshing ? ' adm-ptr-busy' : ''}`}
      style={{ transform: `translate(-50%, ${shown - 44}px)`, opacity: Math.min(1, shown / 40) }}
      role="status"
      aria-live="polite"
    >
      <span className="adm-ptr-icon" style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }} aria-hidden="true">
        ↻
      </span>
      <span className="adm-ptr-text">{refreshing ? 'Refreshing…' : ready ? 'Let go to refresh' : 'Pull to refresh'}</span>
    </div>
  )
}
