import { ExternalLink, HelpCircle, Phone } from 'lucide-react'
import { useState } from 'react'
import { useHoverContext } from '@/lib/hover'
import { distance } from '@/lib/format'
import type { ThreatOut } from '@/lib/types'
import { cx, Sparkline } from '@/lib/ui'
import { set, useStore } from '@/state/store'
import { openTab } from '@/app/tabs'

const level = (s: number) => (s >= 65 ? { label: 'High', cls: 'text-danger' } : s >= 40 ? { label: 'Medium', cls: 'text-amber' } : { label: 'Low', cls: 'text-ink-2' })

function ThreatCard({ t }: { t: ThreatOut }) {
  const comp = useStore((s) => s.competitors.find((c) => c.slug === t.slug))
  const scanning = useStore((s) => !!s.scanning[t.slug])
  const highlighted = useStore((s) => s.highlight?.key === `threat:${t.slug}`)
  const focused = useStore((s) => s.view.competitor === t.slug)
  const hasPrices = useStore((s) => !!s.grid?.cells.some((c) => c.slug === t.slug))
  const contact = useStore((s) => s.contacts.find((c) => c.competitor_slug === t.slug))
  const hover = useHoverContext({
    element_id: `threat:${t.slug}`, kind: 'competitor_card', competitor: t.slug, value: t.score,
    label: `${t.name} threat score ${t.score} (${t.reason})`,
  })
  const delta = t.score - t.prev_score
  const lv = level(t.score)
  const toggle = () => useStore.setState((s) => ({
    viewHistory: [...s.viewHistory, s.view].slice(-20),
    view: { ...s.view, competitor: s.view.competitor === t.slug ? null : t.slug, compare: null },
  }))
  return (
    <div
      {...hover}
      role="button"
      tabIndex={0}
      aria-pressed={focused}
      onClick={toggle}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}
      className={cx(
        'flex min-w-[15rem] flex-1 cursor-pointer flex-col rounded-xl border bg-panel px-3.5 py-3 shadow-[var(--shadow-card)] transition-colors duration-150',
        focused ? 'border-ink/25' : 'border-transparent hover:bg-panel-2',
        highlighted && 'highlight-ring',
      )}
    >
      <div className="flex items-center gap-1.5">
        <span className="truncate text-[0.95rem] font-semibold text-ink" title={t.name}>{t.name}</span>
        {comp?.kind === 'phone' && <Phone size={13} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-label="Prices collected by phone" />}
        {comp?.url && (
          <a href={comp.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={comp.url}
            className="shrink-0 text-ink-3 transition-colors duration-150 hover:text-accent">
            <ExternalLink size={13} strokeWidth={1.75} aria-label="Open their website" />
          </a>
        )}
        {comp?.distance_m != null && <span className="shrink-0 text-[0.8rem] text-ink-3">{distance(comp.distance_m)}</span>}
        {scanning && <span className="ml-auto h-1.5 w-1.5 shrink-0 animate-pulse-dot rounded-full bg-accent" aria-label="Checking now" />}
      </div>
      <div className="mt-1.5 flex items-end gap-3">
        <div className="flex items-baseline gap-1.5">
          <span className={cx('tnum font-[family-name:var(--font-display)] text-[2.1rem] font-extrabold leading-none tracking-[-0.03em]', lv.cls)}>{t.score}</span>
          <span className="text-[0.75rem] text-ink-3">/100 · {lv.label}</span>
          {delta !== 0 && (
            <span className={cx('tnum text-[0.78rem] font-medium', delta > 0 ? 'text-danger' : 'text-green')}>
              {delta > 0 ? '▲' : '▼'}{Math.abs(delta)}
            </span>
          )}
        </div>
        <span className={cx('ml-auto hidden 2xl:block', lv.cls)}><Sparkline values={t.sparkline} width={64} height={22} /></span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-[0.82rem] leading-snug text-ink-2" title={t.reason}>
        {t.reason.replace(/^Threat[^:]*:\s*/i, '')}
        <button
          onClick={(e) => { e.stopPropagation(); openTab('competitors', t.slug) }}
          className="ml-1.5 cursor-pointer font-medium text-[#1F4E79] hover:underline"
        >
          Why {t.score}?
        </button>
      </p>
      {!hasPrices && (
        <p className="mt-1 flex items-center gap-1.5 text-[0.75rem] text-ink-3">
          {comp?.url ? 'No prices on their website' : 'No website listed'}
          {contact && (
            <button
              onClick={(e) => { e.stopPropagation(); set({ emailOpen: contact.id }) }}
              className="cursor-pointer font-medium text-accent hover:underline"
            >
              {contact.status === 'sent' ? '· Add their reply' : contact.to ? '· Ask by email' : '· Add an email'}
            </button>
          )}
        </p>
      )}
    </div>
  )
}

/** One card per tracked competitor, most threatening first. Click to show only them in the grid. */
export function ThreatStrip() {
  const threats = useStore((s) => s.threats)
  const competitors = useStore((s) => s.competitors)
  const [showHelp, setShowHelp] = useState(false)
  if (!threats.length) {
    if (!competitors.length) return null
    return <p className="text-sm text-ink-3">Threat scores appear after the first check of each competitor.</p>
  }
  const sorted = [...threats].sort((a, b) => b.score - a.score)
  return (
    <section aria-label="Competitor threat scores" className="relative flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <span className="text-[0.8rem] font-semibold text-ink-2">Competitors by threat</span>
        <span className="relative inline-flex items-center gap-1.5 text-[0.76rem] text-ink-3">
          <span>Score 0–100 · Click a card to filter</span>
          <button
            type="button"
            onClick={() => setShowHelp((v) => !v)}
            aria-expanded={showHelp}
            aria-label="What does the score out of 100 mean?"
            title="What does this score mean?"
            className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-ink/5 hover:text-[#1F4E79]"
          >
            <HelpCircle size={14} strokeWidth={1.9} aria-hidden="true" />
          </button>
          {showHelp && (
            <div
              role="dialog"
              aria-label="Threat score guide"
              className="absolute right-0 top-full z-30 mt-1.5 w-[18.5rem] rounded-xl border border-line bg-panel p-3.5 text-left text-[0.8rem] leading-relaxed text-ink-2 shadow-[var(--shadow-pop)]"
            >
              <p className="font-semibold text-[#152A32]">What the score out of 100 means</p>
              <p className="mt-1">Combines distance, price gap, recent cuts, openings, and reviews to show how likely a shop is to pull customers away.</p>
              <ul className="mt-2 space-y-0.5 border-t border-line pt-2 text-[0.76rem]">
                <li><span className="font-semibold text-[#152A32]">0–39 Low</span> · Farther or priced higher/similar</li>
                <li><span className="font-semibold text-amber">40–64 Medium</span> · Close by or undercutting key items</li>
                <li><span className="font-semibold text-danger">65–100 High</span> · Strong overlap and aggressive pricing</li>
              </ul>
            </div>
          )}
        </span>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-0.5">
        {sorted.map((t) => <ThreatCard key={t.slug} t={t} />)}
      </div>
    </section>
  )
}
