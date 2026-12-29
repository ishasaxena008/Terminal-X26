import { useEffect, useMemo, useState } from 'react'
import { api } from '@/lib/api'
import { money } from '@/lib/format'
import { postHover } from '@/lib/hover'
import type { HistorySeries } from '@/lib/types'
import { Panel } from '@/lib/ui'
import { set, useStore } from '@/state/store'

// Muted, distinguishable on paper. "You" is always ink.
const PALETTE = ['#00B870', '#A98BFF', '#F2A35E', '#E09BAE', '#4F7DB0', '#005A5A', '#BF7F95']
const BY_SLUG: Record<string, string> = { 'daily-grind': '#00B870', starbucks: '#E09BAE', 'bean-there': '#A98BFF', 'joes-bakery': '#F2A35E' }
const RANGES = [7, 30, 90]

/** Price history for one item across competitors, with news markers. Voice/typed "show me X over the last month" drives it. */
export function Timeline({ className }: { className?: string }) {
  const view = useStore((s) => s.view)
  const signals = useStore((s) => s.signals)
  const competitors = useStore((s) => s.competitors)
  const grid = useStore((s) => s.grid)
  const mode = useStore((s) => s.mode)
  const [series, setSeries] = useState<HistorySeries[]>([])

  const products = grid?.products ?? []
  const product = products.includes(view.product) ? view.product : products[0]

  useEffect(() => {
    if (mode === 'connecting' || !product) { setSeries([]); return }
    api.history({ product, days: view.days, competitor: view.competitor ?? undefined }).then(setSeries).catch(() => setSeries([]))
  }, [product, view.days, view.competitor, grid, mode])

  const colorOf = useMemo(() => {
    const m = new Map<string, string>()
    competitors.forEach((c, i) => m.set(c.slug, BY_SLUG[c.slug] ?? PALETTE[i % PALETTE.length]))
    m.set('us', '#152A32')
    return (slug: string) => m.get(slug) ?? '#8C877C'
  }, [competitors])

  const W = 900, H = 230, P = { l: 52, r: 18, t: 18, b: 26 }
  const { lines, ticks, markers, xTicks, young } = useMemo(() => {
    const all = series.flatMap((s) => s.points)
    if (!all.length) return { lines: [], ticks: [], markers: [], xTicks: [], young: false }
    // only today's checks so far: the chart fills in as Watchdog keeps rechecking
    const young = Math.min(...all.map((p) => new Date(p.at).getTime())) > Date.now() - 86400_000
    const t1 = Date.now(), t0 = t1 - view.days * 86400_000
    const ps = all.map((p) => p.price)
    const lo = Math.floor((Math.min(...ps) - 0.25) * 4) / 4, hi = Math.ceil((Math.max(...ps) + 0.25) * 4) / 4
    const x = (t: number) => P.l + ((Math.max(t, t0) - t0) / (t1 - t0)) * (W - P.l - P.r)
    const y = (v: number) => P.t + (1 - (v - lo) / (hi - lo || 1)) * (H - P.t - P.b)
    const lines = series.map((s) => {
      // step line: a price holds until it changes
      let d = ''
      s.points.forEach((p, i) => {
        const px = x(new Date(p.at).getTime()), py = y(p.price)
        d += i === 0 ? `M${px.toFixed(1)},${py.toFixed(1)}` : `H${px.toFixed(1)}V${py.toFixed(1)}`
      })
      const last = s.points[s.points.length - 1]
      d += `H${(W - P.r).toFixed(1)}`
      return { slug: s.competitor, d, last, ly: y(last.price) }
    })
    const ticks = [lo, (lo + hi) / 2, hi].map((v) => ({ v, y: y(v) }))
    const xTicks = [t0, (t0 + t1) / 2, t1].map((t, i) => ({
      x: x(t), label: i === 2 ? 'today' : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    }))
    const markers = signals
      .filter((s) => new Date(s.at).getTime() >= t0 && (!view.competitor || s.competitor_slug === view.competitor))
      .map((s) => ({ s, x: x(new Date(s.at).getTime()) }))
    return { lines, ticks, markers, xTicks, young }
  }, [series, signals, view.days, view.competitor])

  const name = (slug: string) => (slug === 'us' ? 'You' : competitors.find((c) => c.slug === slug)?.name ?? slug)
  const pick = (patch: Partial<typeof view>) => set((s) => ({ viewHistory: [...s.viewHistory, s.view].slice(-20), view: { ...s.view, ...patch } }))

  return (
    <Panel
      className={className}
      title={<>Price history{product ? ` · ${product}` : ''}{view.competitor ? ` · ${name(view.competitor)}` : ''}</>}
      bodyClassName="flex flex-col p-3"
      actions={product && (
        <>
          <label className="sr-only" htmlFor="sg-product">Item</label>
          <select
            id="sg-product"
            value={product}
            onChange={(e) => pick({ product: e.target.value })}
            className="h-7 max-w-[11rem] cursor-pointer rounded-md border border-line-2 bg-panel px-1.5 text-[0.8rem] text-ink outline-none focus:border-accent"
          >
            {products.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <div className="flex rounded-md p-0.5 ring-1 ring-line-2 ring-inset" role="group" aria-label="Time range">
            {RANGES.map((d) => (
              <button
                key={d}
                onClick={() => pick({ days: d })}
                aria-pressed={view.days === d}
                className={`h-6 cursor-pointer rounded px-1.5 text-[0.75rem] transition-colors duration-150 ${view.days === d ? 'bg-ink text-white' : 'text-ink-2 hover:text-ink'}`}
              >
                {d}d
              </button>
            ))}
          </div>
        </>
      )}
    >
      {lines.length === 0 ? (
        <p className="m-auto max-w-sm text-center text-[0.9rem] text-ink-3">
          {product ? 'No history for this item yet. Each check of a competitor adds a point.' : 'Price history appears once you have prices to compare.'}
        </p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="min-h-0 w-full flex-1" role="img" aria-label={`${product} price history`}>
            {ticks.map((t) => (
              <g key={t.v}>
                <line x1={P.l} x2={W - P.r} y1={t.y} y2={t.y} stroke="#E8E4DC" />
                <text x={P.l - 8} y={t.y + 4} textAnchor="end" fontSize="11" fill="#8C877C" fontFamily="var(--font-mono)">{money(t.v)}</text>
              </g>
            ))}
            {xTicks.map((t, i) => (
              <text key={i} x={t.x} y={H - 6} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} fontSize="11" fill="#8C877C">{t.label}</text>
            ))}
            {markers.map(({ s, x }) => (
              <g
                key={s.id}
                data-hover-id={`marker:signal:${s.id}`}
                onMouseEnter={() => postHover({ element_id: `marker:signal:${s.id}`, kind: 'news_marker', competitor: s.competitor_slug ?? undefined, date: s.at, label: s.headline })}
                className="cursor-help"
              >
                <line x1={x} x2={x} y1={P.t} y2={H - P.b} stroke="#8C877C" strokeDasharray="2 4" />
                <rect x={x - 5} y={P.t - 6} width={10} height={10} rx={2} fill="#FFFFFF" stroke="#57534B" strokeWidth={1.25} />
                <title>{s.headline}</title>
              </g>
            ))}
            {lines.map((l) => (
              <g key={l.slug}>
                <path d={l.d} fill="none" stroke={colorOf(l.slug)} strokeWidth={l.slug === 'us' ? 3.5 : 2.75} strokeLinejoin="round" strokeDasharray={l.slug === 'us' ? '5 4' : undefined} />
                <circle cx={W - P.r} cy={l.ly} r={3} fill={colorOf(l.slug)} />
              </g>
            ))}
          </svg>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-1 text-[0.76rem] text-ink-2">
            {lines.map((l) => (
              <span key={l.slug} className="flex items-center gap-1.5">
                {l.slug === 'us'
                  ? <span className="h-[2px] w-4 border-t-2 border-dashed border-[#152A32]" aria-hidden />
                  : <span className="h-0.5 w-3.5 rounded-full" style={{ background: colorOf(l.slug) }} aria-hidden />}
                {name(l.slug)} <span className="tnum font-mono text-ink-3">{money(l.last.price)}</span>
              </span>
            ))}
            {markers.length > 0 && <span className="flex items-center gap-1.5 text-ink-3"><span className="h-2.5 w-2.5 rounded-[2px] border border-ink-2" aria-hidden /> local news</span>}
            {young && <span className="ml-auto text-ink-3">Tracking started today. History fills in as prices are rechecked.</span>}
          </div>
        </>
      )}
    </Panel>
  )
}
