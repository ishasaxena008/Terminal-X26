// Minimal stand-ins until Person 6's listen/timeline features land. Person 6 replaces these via slots.tsx.
import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { distance, money } from '@/lib/format'
import { postHover, useHoverContext } from '@/lib/hover'
import type { HistorySeries, ResearchCard } from '@/lib/types'
import { Badge, Button, cx, Panel } from '@/lib/ui'
import { toast, useStore } from '@/state/store'

export function FallbackListeningPill() {
  const listening = useStore((s) => s.listening)
  return (
    <button
      onClick={() => api.listen(!listening).catch((e) => toast(`Listen failed: ${e.message}`, 'error'))}
      className={cx(
        'flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-sm font-semibold transition-colors',
        listening ? 'border-danger/60 bg-danger/15 text-danger' : 'border-line-2 text-ink-3 hover:text-ink',
      )}
    >
      <span className={cx('h-2.5 w-2.5 rounded-full', listening ? 'animate-pulse-dot bg-danger' : 'bg-ink-3')} />
      {listening ? 'Listening' : 'Listen off'}
    </button>
  )
}

export function FallbackResearchCard({ card }: { card: ResearchCard }) {
  const hover = useHoverContext({ element_id: `research:${card.id}`, kind: 'research_card', competitor: card.name, label: `Research on ${card.name}` })
  const prices = Array.isArray(card.prices) ? (card.prices as { product?: string; price?: number }[]) : []
  return (
    <div {...hover} className="rounded-xl border border-accent/30 bg-accent/[0.04] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-accent">🎧 You mentioned…</span>
        {card.threat_estimate != null && <Badge tone="amber">threat ~{card.threat_estimate}</Badge>}
      </div>
      <h3 className="mt-1 text-lg font-semibold">{card.name} {card.distance_m != null && <span className="text-sm font-normal text-ink-3">· {distance(card.distance_m)} away</span>}</h3>
      <p className="mt-1 text-sm text-ink-2">{card.status === 'researching' ? 'Researching…' : card.summary}</p>
      {prices.length > 0 && (
        <p className="tnum mt-1.5 text-sm text-ink-2">{prices.map((p) => `${p.product} ${money(p.price)}`).join(' · ')}</p>
      )}
      {card.news?.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-sm">
          {card.news.slice(0, 2).map((n) => <li key={n.url}><a className="text-accent hover:underline" href={n.url} target="_blank" rel="noreferrer">{n.headline}</a> <span className="text-ink-3">· {n.source}</span></li>)}
        </ul>
      )}
      {card.status === 'ready' && (
        <Button size="sm" variant="chip" className="mt-2.5" onClick={() => api.addCompetitor({ name: card.name }).then(() => toast(`Now tracking ${card.name}`, 'success')).catch((e) => toast(e.message, 'error'))}>
          Track them?
        </Button>
      )}
    </div>
  )
}

const LINE_COLORS: Record<string, string> = { 'daily-grind': '#F43F5E', 'bean-there': '#F59E0B', 'joes-bakery': '#A78BFA', starbucks: '#10B981' }
const MARKER: Record<string, string> = { news: '📰', opening: '📍', hiring: '💼', review: '⭐' }

export function FallbackTimeline({ className }: { className?: string }) {
  const view = useStore((s) => s.view)
  const signals = useStore((s) => s.signals)
  const competitors = useStore((s) => s.competitors)
  const grid = useStore((s) => s.grid)
  const mode = useStore((s) => s.mode)
  const [series, setSeries] = useState<HistorySeries[]>([])

  useEffect(() => {
    if (mode === 'connecting') return
    api.history({ product: view.product, days: view.days, competitor: view.competitor ?? undefined }).then(setSeries).catch(() => setSeries([]))
  }, [view.product, view.days, view.competitor, grid, mode])

  const W = 900, H = 240, P = { l: 48, r: 16, t: 16, b: 28 }
  const { lines, ticks, markers } = useMemo(() => {
    const all = series.flatMap((s) => s.points)
    if (!all.length) return { lines: [], ticks: [], markers: [] }
    const t0 = Date.now() - view.days * 86400_000, t1 = Date.now()
    const ps = all.map((p) => p.price)
    const lo = Math.floor((Math.min(...ps) - 0.25) * 4) / 4, hi = Math.ceil((Math.max(...ps) + 0.25) * 4) / 4
    const x = (t: number) => P.l + ((t - t0) / (t1 - t0)) * (W - P.l - P.r)
    const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b)
    const lines = series.map((s) => ({
      slug: s.competitor,
      d: s.points.map((p, i) => `${i ? 'L' : 'M'}${x(new Date(p.at).getTime()).toFixed(1)},${y(p.price).toFixed(1)}`).join(' '),
      last: s.points[s.points.length - 1],
      lx: x(new Date(s.points[s.points.length - 1].at).getTime()), ly: y(s.points[s.points.length - 1].price),
    }))
    const ticks = [lo, (lo + hi) / 2, hi].map((v) => ({ v, y: y(v) }))
    const markers = signals
      .filter((s) => new Date(s.at).getTime() >= t0 && (!view.competitor || s.competitor_slug === view.competitor))
      .map((s) => ({ s, x: x(new Date(s.at).getTime()) }))
    return { lines, ticks, markers }
  }, [series, signals, view.days, view.competitor])

  const name = (slug: string) => competitors.find((c) => c.slug === slug)?.name ?? slug
  return (
    <Panel
      className={className}
      title={<>Price timeline · {view.product}{view.competitor ? ` · ${name(view.competitor)}` : ''} · last {view.days} days</>}
      bodyClassName="p-3"
    >
      {lines.length === 0 ? <p className="p-4 text-ink-3">No price history for this view yet.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full max-h-[460px] w-full">
          {ticks.map((t) => (
            <g key={t.v}>
              <line x1={P.l} x2={W - P.r} y1={t.y} y2={t.y} stroke="#1F2937" />
              <text x={P.l - 8} y={t.y + 4} textAnchor="end" fontSize="11" fill="#6B7280">{money(t.v)}</text>
            </g>
          ))}
          {markers.map(({ s, x }) => (
            <g key={s.id} data-hover-id={`marker:signal:${s.id}`} onMouseEnter={() => postHover({ element_id: `marker:signal:${s.id}`, kind: 'news_marker', competitor: s.competitor_slug ?? undefined, date: s.at, label: s.headline })}>
              <line x1={x} x2={x} y1={P.t} y2={H - P.b} stroke="#22D3EE" strokeDasharray="3 4" opacity={0.5} />
              <text x={x} y={P.t + 12} textAnchor="middle" fontSize="16">{MARKER[s.type] ?? '•'}</text>
              <title>{s.headline}</title>
            </g>
          ))}
          {lines.map((l) => (
            <g key={l.slug}>
              <path d={l.d} fill="none" stroke={LINE_COLORS[l.slug] ?? '#22D3EE'} strokeWidth={2.5} strokeLinejoin="round" />
              <circle cx={l.lx} cy={l.ly} r={4} fill={LINE_COLORS[l.slug] ?? '#22D3EE'} />
            </g>
          ))}
        </svg>
      )}
      <div className="flex flex-wrap gap-3 px-2 text-xs text-ink-2">
        {lines.map((l) => <span key={l.slug} className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm" style={{ background: LINE_COLORS[l.slug] ?? '#22D3EE' }} />{name(l.slug)}</span>)}
      </div>
    </Panel>
  )
}
