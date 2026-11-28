import { useEffect, useState } from 'react'
import { timeAgo } from '@/lib/format'
import { setMuted } from '@/lib/speech'
import { cx } from '@/lib/ui'
import { useStore } from '@/state/store'
import { ListeningPill } from './slots'

function Radar() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="13" fill="none" stroke="#22D3EE" strokeWidth="1.5" opacity=".35" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#22D3EE" strokeWidth="1.5" opacity=".7" />
      <g style={{ transformOrigin: '16px 16px', animation: 'spin 4s linear infinite' }}>
        <path d="M16 16 L27 9" stroke="#22D3EE" strokeWidth="2.5" strokeLinecap="round" />
      </g>
      <circle cx="16" cy="16" r="2.2" fill="#22D3EE" />
      <style>{'@keyframes spin{to{transform:rotate(360deg)}}'}</style>
    </svg>
  )
}

export function TopBar() {
  const competitors = useStore((s) => s.competitors)
  const last = useStore((s) => s.last_scan_at)
  const scanning = useStore((s) => Object.values(s.scanning).some(Boolean))
  const muted = useStore((s) => s.muted)
  const mode = useStore((s) => s.mode)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t) }, [])

  return (
    <header className="flex items-center gap-5 border-b border-line bg-bg/90 px-6 py-3 backdrop-blur">
      <div className="flex items-center gap-2.5">
        <Radar />
        <span className="text-2xl font-bold tracking-tight">SignalGrid</span>
        <span className="text-2xl font-light text-ink-3">·</span>
        <span className="text-2xl font-medium text-ink-2">Priya’s Café</span>
      </div>
      <div className="flex items-center gap-2 text-base text-ink-2">
        <span className={cx('h-2 w-2 rounded-full', scanning ? 'animate-pulse-dot bg-accent' : 'bg-green')} />
        Watching {competitors.length || '–'} competitors · {scanning ? 'scanning now…' : `last scan ${timeAgo(last)}`}
      </div>
      <div className="ml-auto flex items-center gap-3">
        {mode === 'mock' && <span className="rounded-md border border-amber/40 px-2 py-0.5 text-xs font-semibold text-amber">MOCK DATA</span>}
        <ListeningPill />
        <button
          onClick={() => setMuted(!muted)}
          title={muted ? 'Unmute spoken updates' : 'Mute spoken updates'}
          className="cursor-pointer rounded-full border border-line-2 px-3 py-1 text-sm text-ink-2 hover:text-ink"
        >
          {muted ? '🔇 Muted' : '🔊 Voice'}
        </button>
      </div>
    </header>
  )
}
