'use client'

import { useEffect, useRef } from 'react'

/**
 * The timeline's sideways scroller. On a phone only about a week fits, and the
 * window opens on last week, so start scrolled with today just right of the
 * pinned names.
 */
export default function TimelineScroll({
  className,
  style,
  children,
}: {
  className: string
  style: React.CSSProperties
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = ref.current
    const todayCell = box?.querySelector<HTMLElement>('.adm-tl-date.adm-tl-today')
    const label = box?.querySelector<HTMLElement>('.adm-tl-label')
    if (!box || !todayCell || !label || box.scrollWidth <= box.clientWidth) return
    box.scrollLeft = Math.max(0, todayCell.offsetLeft - label.offsetWidth - todayCell.offsetWidth)
  }, [])
  return (
    <div ref={ref} className={className} style={style}>
      {children}
    </div>
  )
}
