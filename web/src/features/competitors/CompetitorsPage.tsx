// Competitors page: why ONE competitor is a threat, and what they've been doing.
// Deliberately shows what Overview doesn't: the score breakdown, their history, only what changed.
import { HelpCircle, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTab, openTab } from '@/app/tabs'
import { api } from '@/lib/api'
import { distance, money, timeAgo } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { ThreatBreakdown } from '@/lib/types'
import { Badge, cx } from '@/lib/ui'
import { set, useStore } from '@/state/store'

const NO_CELLS: never[] = []
const PLAIN: Record<string, string> = { distance: 'closeness', drops: 'recent price cuts', opening: 'a new café nearby', gap: 'lower prices', reviews: 'reviews' }

const DOT: Record<string, string> = {
  price_down: 'bg-danger', price_up: 'bg-amber', fee_added: 'bg-amber', fee_removed: 'bg-green', shrinkflation: 'bg-amber',
  opening: 'bg-[#00B870]', hiring: 'bg-[#A98BFF]', news: 'bg-[#4F7DB0]', review: 'bg-[#E09BAE]',
}

function Chips({ active }: { active: string }) {
  const all = useStore((s) => s.threats)
  const threats = useMemo(() => [...all].sort((a, b) => b.score - a.score), [all])
  return (
    <div className="flex flex-wrap items-center gap-2">
      {threats.map((t) => (
        <button
          key={t.slug}
          onClick={() => openTab('competitors', t.slug)}
          className={cx(
            'cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition-colors duration-150',
            t.slug === active ? 'border-[#152A32] bg-[#152A32] font-semibold text-white' : 'border-line bg-panel text-ink-2 hover:text-ink',
          )}
        >
          {t.name}
          <span className={cx('tnum ml-2 font-semibold', t.slug === active ? (t.score >= 40 ? 'text-[#FFB3B1]' : 'text-white') : t.score >= 40 ? 'text-danger' : 'text-ink')}>{t.score}</span>
        </button>
      ))}
      <button
        type="button"
        onClick={() => set({ addCompetitorOpen: true })}
        className="ml-auto inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-dashed border-line-2 bg-panel px-3.5 py-1.5 text-sm font-medium text-[#1F4E79] transition-colors duration-150 hover:border-[#1F4E79] hover:bg-accent-soft"
      >
        <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
        Add competitor
      </button>
    </div>
  )
}

function WhyBox({ slug }: { slug: string }) {
  const [b, setB] = useState<ThreatBreakdown | null>(null)
  const [failed, setFailed] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const threat = useStore((s) => s.threats.find((t) => t.slug === slug))
  const hover = useHoverContext({ element_id: `why:${slug}`, kind: 'competitor_card', competitor: slug, value: threat?.score, label: `Why ${threat?.name} is a threat` })
  useEffect(() => {
    setFailed(false)
    api.threatBreakdown(slug).then(setB).catch(() => setFailed(true))
  }, [slug, threat?.score])

  const score = b?.score ?? threat?.score ?? 0
  const prev = b?.prev_score ?? threat?.prev_score ?? score
  const lead = b ? [...b.factors].filter((f) => f.points > 0).sort((x, y) => y.points - x.points).slice(0, 2).map((f) => PLAIN[f.key] ?? f.label.toLowerCase()) : []

  return (
    <section {...hover} className="rounded-xl border border-line bg-panel-2 px-6 py-5">
      <div className="flex items-start gap-6">
        <div className="min-w-0">
          <h2 className="font-[family-name:var(--font-display)] text-[1.6rem] font-extrabold tracking-[-0.02em] text-[#152A32]">
            Why {threat?.name ?? b?.name} is a {score}
          </h2>
          <p className="mt-1 max-w-[62ch] text-[0.95rem] text-ink-2">
            Every point comes from something Watchdog actually saw.
            {lead.length > 0 && ` ${lead[0][0].toUpperCase()}${lead[0].slice(1)}${lead[1] ? ` and ${lead[1]}` : ''} matter most.`}
          </p>
        </div>
        <div className="relative ml-auto shrink-0 text-right">
          <div className={cx('tnum font-[family-name:var(--font-display)] text-[3.4rem] font-extrabold leading-[0.9] tracking-[-0.03em]', score >= 40 ? 'text-danger' : 'text-[#152A32]')}>{score}</div>
          <div className="mt-1 flex items-center justify-end gap-1.5 text-[0.85rem] text-ink-3">
            <span>out of 100{prev !== score ? `, ${score > prev ? 'up' : 'down'} from ${prev}` : ''}</span>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setShowHelp((v) => !v) }}
              aria-expanded={showHelp}
              aria-label="What does this score out of 100 mean?"
              title="What does this score mean?"
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-ink/5 hover:text-[#1F4E79] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <HelpCircle size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
          {showHelp && (
            <div
              role="dialog"
              aria-label="Threat score guide"
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full z-30 mt-2 w-[19rem] rounded-xl border border-line bg-panel p-4 text-left text-[0.84rem] leading-relaxed text-ink-2 shadow-[var(--shadow-pop)]"
            >
              <p className="font-semibold text-[#152A32]">What the score out of 100 means</p>
              <p className="mt-1">
                It measures how strongly this competitor could pull customers from you based on distance, price gap, recent cuts, openings, and reviews.
              </p>
              <ul className="mt-2.5 space-y-1 border-t border-line pt-2 text-[0.8rem]">
                <li><span className="font-semibold text-[#152A32]">0–39 (Low):</span> Farther away or priced similar/higher than you.</li>
                <li><span className="font-semibold text-amber">40–64 (Medium):</span> Worth watching—close by or undercutting on key items.</li>
                <li><span className="font-semibold text-danger">65–100 (High):</span> Strong overlap, recent cuts, or big price gap right nearby.</li>
              </ul>
            </div>
          )}
        </div>
      </div>

      {failed && <p className="mt-4 text-sm text-ink-3">The breakdown isn't available right now. The score above is the latest one.</p>}
      {!b && !failed && <p className="mt-4 text-sm text-ink-3">Working out the breakdown…</p>}
      {b && (
        <div className="mt-4">
          {b.factors.map((f) => (
            <div key={f.key} className="grid grid-cols-[13rem_minmax(0,1fr)_14rem_4rem] items-center gap-4 border-t border-line py-3">
              <span className={cx('font-semibold', f.points > 0 ? 'text-[#152A32]' : 'text-ink-2')}>{f.label}</span>
              <span className={cx('text-[0.95rem]', f.points === 0 && 'text-ink-3')}>
                {f.evidence}
                {f.demo && <Badge tone="amber" className="ml-2 align-middle">sample data</Badge>}
              </span>
              <span className="h-2 overflow-hidden rounded-full bg-line">
                <span className="block h-full rounded-full bg-[#1F4E79]" style={{ width: `${Math.max(0, Math.min(100, (f.points / f.max) * 100))}%` }} />
              </span>
              <span className="tnum text-right font-semibold">{f.points}<span className="font-normal text-ink-3"> / {f.max}</span></span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export function CompetitorsPage() {
  const threats = useStore((s) => s.threats)
  const chosen = useTab((s) => s.slug)
  const slug = chosen && threats.some((t) => t.slug === chosen) ? chosen : [...threats].sort((a, b) => b.score - a.score)[0]?.slug
  const comp = useStore((s) => s.competitors.find((c) => c.slug === slug))
  const insights = useStore((s) => s.insights)
  const signals = useStore((s) => s.signals)
  const grid = useStore((s) => s.grid)
  const cells = grid?.cells ?? NO_CELLS

  const events = useMemo(() => {
    const changes = insights.filter((i) => i.change.competitor_slug === slug).map((i) => ({
      id: `c${i.change.id}`, at: i.change.detected_at, kind: i.change.kind, text: i.change.summary, demo: false,
    }))
    const sigs = signals.filter((s) => s.competitor_slug === slug).map((s) => ({
      id: `s${s.id}`, at: s.at, kind: s.type, text: s.headline, demo: !!s.demo,
    }))
    return [...changes, ...sigs].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)
  }, [insights, signals, slug])

  const changed = cells.filter((c) => c.slug === slug && c.prev_price != null)
  const unchanged = cells.filter((c) => c.slug === slug).length - changed.length
  const responses = insights.filter((i) => i.change.competitor_slug === slug)
    .flatMap((i) => i.actions.filter((a) => a.status === 'awaiting_approval' || a.status === 'approved'))

  if (!slug) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-ink-3">Competitors show up here once Watchdog has checked them.</p>
        <button
          type="button"
          onClick={() => set({ addCompetitorOpen: true })}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1F4E79] px-4 text-sm font-medium text-[#FFFDF2] transition-colors hover:bg-[#173D60]"
        >
          <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
          Add competitor manually
        </button>
      </main>
    )
  }

  return (
    <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(360px,32%)] gap-4 overflow-auto p-4">
      <div className="flex min-w-0 flex-col gap-4">
        <Chips active={slug} />
        <section className="flex items-end gap-6 rounded-xl bg-panel px-6 py-5 shadow-[var(--shadow-card)]">
          <div className="min-w-0">
            <h1 className="font-[family-name:var(--font-display)] text-[2.4rem] font-extrabold leading-none tracking-[-0.025em] text-[#152A32]">{comp?.name}</h1>
            <p className="mt-2 text-[0.95rem] text-ink-2">
              {comp?.kind === 'phone' ? 'Prices collected by phone.' : comp?.url ? 'Watchdog reads their public menu page.' : 'No website on file.'}
              {comp?.last_checked_at && ` Last checked ${timeAgo(comp.last_checked_at)}.`}
            </p>
          </div>
          <div className="tnum ml-auto flex gap-8">
            {comp?.distance_m != null && <div><div className="text-[0.8rem] text-ink-3">Distance</div><div className="text-[1.35rem] font-semibold">{distance(comp.distance_m)}</div></div>}
            <div><div className="text-[0.8rem] text-ink-3">Changes seen</div><div className="text-[1.35rem] font-semibold">{events.filter((e) => e.id.startsWith('c')).length}</div></div>
          </div>
        </section>
        <WhyBox slug={slug} />
        <section className="rounded-xl bg-panel px-6 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">What they've been doing <span className="ml-2 text-sm font-normal text-ink-3">price changes and local news, newest first</span></h2>
          {events.length === 0 && <p className="mt-3 text-sm text-ink-3">Nothing yet. Changes appear here as soon as Watchdog spots them.</p>}
          <ul className="mt-2">
            {events.map((e) => (
              <li key={e.id} className="grid grid-cols-[7rem_1rem_minmax(0,1fr)] items-start gap-3 border-b border-line py-2.5 last:border-b-0">
                <span className="tnum pt-0.5 text-[0.82rem] text-ink-3">{timeAgo(e.at)}</span>
                <span className={cx('mt-1.5 h-2.5 w-2.5 rounded-full', DOT[e.kind] ?? 'bg-ink-3')} />
                <span className="text-[0.98rem]">
                  {e.text}
                  {e.demo && <Badge tone="amber" className="ml-2 align-middle">sample data</Badge>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        <section className="rounded-xl bg-panel px-5 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">Their menu: what changed</h2>
          {changed.length === 0 && <p className="mt-2 text-sm text-ink-3">No price changes yet.</p>}
          {changed.map((c) => (
            <div key={c.product} className="tnum mt-2 flex items-center gap-3 border-b border-line pb-2 last:border-b-0">
              <span className="min-w-0 flex-1 truncate">{c.product}</span>
              <span className="text-sm text-ink-3 line-through">{money(c.prev_price)}</span>
              <span className="font-semibold">{money(c.price)}</span>
              {c.delta_pct != null && <Badge tone={c.delta_pct < 0 ? 'danger' : 'neutral'}>{c.delta_pct > 0 ? '+' : ''}{Math.round(c.delta_pct)}% vs you</Badge>}
            </div>
          ))}
          {unchanged > 0 && <p className="mt-2 text-[0.85rem] text-ink-3">The other {unchanged} items haven't changed. The full side-by-side grid is on Overview.</p>}
        </section>

        <section className="rounded-xl bg-panel px-5 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">Your response</h2>
          {responses.length === 0 && <p className="mt-2 text-sm text-ink-3">No response chosen yet. Pick one from the alert on Overview, or just say it.</p>}
          {responses.map((a) => (
            <div key={a.id} className="mt-2 flex items-center gap-3">
              <span className="min-w-0 flex-1">{a.label}</span>
              <Badge tone={a.status === 'approved' ? 'green' : 'amber'}>{a.status === 'approved' ? 'Approved' : 'Awaiting approval'}</Badge>
            </div>
          ))}
        </section>

        <section className="rounded-xl bg-panel px-5 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">Ask about {comp?.name}</h2>
          <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink-2">
            Point at anything here, hold <kbd className="rounded border border-line bg-panel-2 px-1.5 text-[0.8rem]">Space</kbd> and ask, for example “Should I worry about them?”
          </p>
        </section>
      </aside>
    </main>
  )
}
