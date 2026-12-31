'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Bell } from 'lucide-react'

export function NotificationBell({ tripId, href, initialCount }: { tripId: string; href: string; initialCount: number }) {
  const [count, setCount] = useState(initialCount)

  useEffect(() => { setCount(initialCount) }, [initialCount])

  useEffect(() => {
    let active = true
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const res = await fetch(`/api/t/${tripId}/notifications/count`, { cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as { count?: number }
        if (active && typeof data.count === 'number') setCount(data.count)
      } catch {
        // Silent retry on next interval
      }
    }
    const timer = window.setInterval(refresh, 30_000)
    const onVis = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [tripId])

  return (
    <Link
      href={href}
      className="relative rounded-full p-2.5 text-ink/70 transition-colors hover:bg-ink/5 hover:text-ink"
      aria-label={`Notifications${count ? `, ${count} unread` : ''}`}
    >
      <Bell className="h-5 w-5" />
      {count > 0 && (
        <span className="num absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[10px] font-semibold text-on-accent ring-2 ring-raised">
          {count}
        </span>
      )}
    </Link>
  )
}
