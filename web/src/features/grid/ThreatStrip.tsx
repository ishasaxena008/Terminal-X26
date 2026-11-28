import { motion } from 'framer-motion'
import { useHoverContext } from '@/lib/hover'
import { distance } from '@/lib/format'
import type { ThreatOut } from '@/lib/types'
import { cx, Skeleton, Sparkline } from '@/lib/ui'
import { useStore } from '@/state/store'

const scoreColor = (s: number) => (s >= 65 ? '#F43F5E' : s >= 40 ? '#F59E0B' : '#10B981')

function ThreatCard({ t }: { t: ThreatOut }) {
  const comp = useStore((s) => s.competitors.find((c) => c.slug === t.slug))
  const scanning = useStore((s) => !!s.scanning[t.slug])
  const highlighted = useStore((s) => s.highlight?.key === `threat:${t.slug}`)
  const hover = useHoverContext({
    element_id: `threat:${t.slug}`, kind: 'competitor_card', competitor: t.slug, value: t.score,
    label: `${t.name} threat score ${t.score} (${t.reason})`,
  })
  const delta = t.score - t.prev_score
  const color = scoreColor(t.score)
  return (
    <motion.div
      layout
      {...hover}
      className={cx(
        'relative flex min-w-0 flex-1 items-center gap-3 overflow-hidden rounded-xl border border-line bg-panel py-3 pl-4 pr-3',
        highlighted && 'highlight-ring',
      )}
    >
      <div className="absolute inset-y-0 left-0 w-1" style={{ background: color }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-lg font-semibold" title={t.name}>{t.name}</span>
          {comp?.kind === 'phone' && <span title="Prices collected by phone">📞</span>}
          {comp?.distance_m != null && <span className="shrink-0 text-sm text-ink-3">{distance(comp.distance_m)}</span>}
          {scanning && <span className="h-2 w-2 animate-pulse-dot rounded-full bg-accent" title="Scanning" />}
        </div>
        <p className="mt-0.5 line-clamp-2 text-sm leading-snug text-ink-2" title={t.reason}>{t.reason}</p>
      </div>
      <div className="hidden shrink-0 2xl:block"><Sparkline values={t.sparkline} color={color} width={72} /></div>
      <div className="flex w-[4.5rem] flex-col items-end">
        <motion.span key={t.score} initial={{ scale: 1.35, color: '#fff' }} animate={{ scale: 1, color }} transition={{ duration: 0.6 }}
          className="tnum text-4xl font-extrabold leading-none">
          {t.score}
        </motion.span>
        {delta !== 0 && (
          <span className={cx('tnum mt-1 text-sm font-bold', delta > 0 ? 'text-danger' : 'text-green')}>
            {delta > 0 ? '↑' : '↓'} {Math.abs(delta)}
          </span>
        )}
      </div>
    </motion.div>
  )
}

export function ThreatStrip() {
  const threats = useStore((s) => s.threats)
  const loaded = useStore((s) => s.loaded)
  if (!loaded) return <div className="flex gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[84px] flex-1 rounded-xl" />)}</div>
  if (!threats.length) return <div className="rounded-xl border border-dashed border-line p-4 text-ink-3">No competitors tracked yet.</div>
  const sorted = [...threats].sort((a, b) => b.score - a.score)
  return <div className="flex gap-3">{sorted.map((t) => <ThreatCard key={t.slug} t={t} />)}</div>
}
