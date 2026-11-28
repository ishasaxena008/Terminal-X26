import { ArrowLeft, Mail, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { timeAgo } from '@/lib/format'
import { setMuted } from '@/lib/speech'
import { cx } from '@/lib/ui'
import { goHome, set, useStore } from '@/state/store'
import { ListenButton } from '@/features/insights/ListenButton'
import { openTab, type Tab, useTab } from './tabs'

function Mark() {
  return <span aria-hidden className="h-3 w-3 rotate-45 rounded-[3px] bg-[#7FE5B6] ring-1 ring-[#4FC995]" />
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'competitors', label: 'Competitors' },
  { id: 'research', label: 'Research' },
]

export function TopBar() {
  const competitors = useStore((s) => s.competitors)
  const last = useStore((s) => s.last_scan_at)
  const scanning = useStore((s) => Object.values(s.scanning).some(Boolean))
  const muted = useStore((s) => s.muted)
  const mode = useStore((s) => s.mode)
  const online = useStore((s) => s.backendOnline)
  const biz = useStore((s) => s.business)
  const emailFrom = useStore((s) => s.emailFrom)
  const tab = useTab((s) => s.tab)
  const researchCount = useStore((s) => s.research.length)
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
      <button
        onClick={() => { goHome(); openTab('overview') }}
        title="Home"
        className="-ml-1.5 flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1 text-ink transition-colors duration-150 hover:bg-ink/5"
      >
        <Mark />
        <span className="font-[family-name:var(--font-display)] text-[1.6rem] font-extrabold leading-none tracking-[-0.03em] text-[#1F4E79]">Watchdog</span>
        {biz && <span className="max-w-[16rem] truncate text-[1.05rem] text-ink-3">/ {biz.name}</span>}
      </button>
      {biz && (
        <nav className="flex h-full items-stretch gap-1" aria-label="Pages">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => { if (t.id === 'overview') goHome(); openTab(t.id) }}
              aria-current={tab === t.id ? 'page' : undefined}
              className={cx(
                'flex cursor-pointer items-center gap-1.5 border-b-2 px-3 text-[0.95rem] transition-colors duration-150',
                tab === t.id ? 'border-[#1F4E79] font-semibold text-[#1F4E79]' : 'border-transparent text-ink-2 hover:text-ink',
              )}
            >
              {t.label}
              {t.id === 'research' && researchCount > 0 && (
                <span className="tnum rounded-full bg-[#1F4E79] px-1.5 text-[0.7rem] font-semibold leading-[1.15rem] text-white">{researchCount}</span>
              )}
            </button>
          ))}
        </nav>
      )}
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
            onClick={() => set({ setupOpen: true })}
            title={`Change the website or address${biz.website ? ` (now ${biz.website})` : ''}`}
            className="hidden h-9 max-w-[20rem] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink lg:flex"
          >
            <ArrowLeft size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />
            <span className="truncate">{biz.website?.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') ?? biz.address ?? 'Change'}</span>
            <span className="shrink-0 text-ink-3">· Change</span>
          </button>
        )}
        {mode === 'mock' && <span className="rounded-md bg-amber-soft px-2 py-0.5 text-xs font-medium text-amber">Sample data</span>}
        <button
          onClick={() => set({ settingsOpen: true })}
          title={emailFrom ? `Price requests are sent from ${emailFrom}` : 'Set up the email account price requests are sent from'}
          className="flex h-9 max-w-[16rem] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
        >
          <Mail size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
          <span className="truncate">{emailFrom ?? 'Email'}</span>
          {!emailFrom && <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber" />}
        </button>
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
