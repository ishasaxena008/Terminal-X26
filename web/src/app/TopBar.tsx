import { MapPin, Volume2, VolumeX } from 'lucide-react'
import { api } from '@/lib/api'
import { useEffect, useState } from 'react'
import { timeAgo } from '@/lib/format'
import { setMuted } from '@/lib/speech'
import { cx } from '@/lib/ui'
import { toast, useStore } from '@/state/store'
import { ListenButton } from '@/features/insights/ListenButton'

function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="7" fill="currentColor" />
      <path d="M9 21.5h3.5v-6H9zM14.25 21.5h3.5v-11h-3.5zM19.5 21.5H23V13h-3.5z" fill="var(--color-bg)" />
    </svg>
  )
}

export function TopBar() {
  const competitors = useStore((s) => s.competitors)
  const last = useStore((s) => s.last_scan_at)
  const scanning = useStore((s) => Object.values(s.scanning).some(Boolean))
  const muted = useStore((s) => s.muted)
  const mode = useStore((s) => s.mode)
  const online = useStore((s) => s.backendOnline)
  const biz = useStore((s) => s.business)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(t) }, [])

  const n = competitors.length
  const status = !online && mode !== 'mock'
    ? 'Not connected'
    : scanning
      ? 'Checking competitor sites…'
      : n === 0
        ? 'No competitors tracked yet'
        : `Watching ${n} competitor${n === 1 ? '' : 's'} · checked ${timeAgo(last)}`

  return (
    <header className="flex h-14 shrink-0 items-center gap-4 border-b border-line bg-bg px-5">
      <div className="flex items-center gap-2.5 text-ink">
        <Mark />
        <span className="text-[1.05rem] font-semibold tracking-[-0.01em]">SignalGrid</span>
        {biz && <span className="text-[1.05rem] text-ink-3">/ {biz.name}</span>}
      </div>
      <div className="flex items-center gap-2 text-sm text-ink-2">
        <span
          aria-hidden
          className={cx('h-1.5 w-1.5 rounded-full', !online && mode !== 'mock' ? 'bg-danger' : scanning ? 'animate-pulse-dot bg-accent' : 'bg-green')}
        />
        {status}
      </div>
      <div className="ml-auto flex items-center gap-1.5">
        {biz && (
          <button
            onClick={() => {
              if (window.confirm(`Start over with a different business? This clears ${biz.name}'s competitors and history.`)) {
                api.reset().catch((e) => toast(`Couldn't reset: ${e.message}`, 'error'))
              }
            }}
            title={biz.address ?? undefined}
            className="hidden h-9 max-w-[18rem] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink lg:flex"
          >
            <MapPin size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />
            <span className="truncate">{biz.address ?? 'Location'}</span>
            <span className="shrink-0 text-ink-3">· Change</span>
          </button>
        )}
        {mode === 'mock' && <span className="rounded-md bg-amber-soft px-2 py-0.5 text-xs font-medium text-amber">Sample data</span>}
        <ListenButton />
        <button
          onClick={() => setMuted(!muted)}
          aria-pressed={!muted}
          title={muted ? 'Read updates aloud' : 'Stop reading updates aloud'}
          className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
        >
          {muted ? <VolumeX size={16} strokeWidth={1.75} aria-hidden /> : <Volume2 size={16} strokeWidth={1.75} aria-hidden />}
          {muted ? 'Muted' : 'Speak'}
        </button>
      </div>
    </header>
  )
}
