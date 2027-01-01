'use client'

import { useEffect, useState } from 'react'
import { indiaSession, usSession } from '@/lib/home-status'
import { primeNseHolidaysInBrowser } from '@/lib/market-hours'
import { visibleInterval } from '@/lib/shell-fetch'

export default function MarketHours() {
  /*
   * PATCH 0965 UX — "Market open/closed" header badge.
   * Root cause: the previous component computed open-status once via
   * useMemo with an empty dep list. On a long-lived dashboard tab the
   * status went stale — a market that opened/closed mid-session never
   * updated the badge. Labels were also minimal ("NSE" only) so users
   * couldn't tell at a glance whether the session was live.
   * Fix: drive the badge from state that refreshes every 60 s with
   * setInterval, and render the explicit "Open"/"Closed" suffix per the
   * UX spec. Initial state mirrors SSR (all-closed → no hydration
   * mismatch) and gets overwritten on first effect tick. Compact pill
   * styling so the header doesn't grow.
   */
  const [tick, setTick] = useState(0)
  useEffect(() => {
    // Run immediately, then every 60 s. Cheap pure-fn call — no IO.
    // zzz855: the timer sleeps while the tab is hidden and catches up on return.
    setTick((t) => t + 1)
    // zzz905: holidays beyond the built-in 2026 list come from the collected NSE calendar; re-render once loaded.
    primeNseHolidaysInBrowser().then(() => setTick((t) => t + 1)).catch(() => {})
    return visibleInterval(() => setTick((t) => t + 1), 60_000)
  }, [])
  const now=tick?new Date():null;
  const markets=[
    {name:'NSE',session:now?indiaSession(now):null},
    {name:'NYSE',session:now?usSession(now):null},
  ]

  return (
    <div className="flex items-center gap-2">
      {markets.map((m) => {
        const dotColor = m.session?.open ? '#10B981' /* green */ : '#F59E0B' /* amber */
        const label = !m.session ? m.name : m.session.open ? `${m.name} Open` : `${m.name} Closed`
        return (
          <span
            key={m.name}
            title={m.session?`${m.name} · ${m.session.label}. ${m.session.note}`:m.name}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 8px',
              borderRadius: 6,
              border: `1px solid ${dotColor}40`,
              backgroundColor: `${dotColor}12`,
              fontSize: 11,
              fontWeight: 600,
              color: dotColor,
              lineHeight: 1,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: dotColor,
                boxShadow: m.session?.open ? `0 0 6px ${dotColor}` : 'none',
              }}
            />
            {label}
          </span>
        )
      })}
    </div>
  )
}
