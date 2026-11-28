import { ArrowLeftRight, Check, Link2, Pause, Tag } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { money, timeAgo } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { ActionOut, ChangeOut, InsightOut } from '@/lib/types'
import { Badge, Button, cx, severityTone } from '@/lib/ui'
import { toast, useStore } from '@/state/store'

const KIND_LABEL: Record<string, string> = {
  price_down: 'Price cut', price_up: 'Price rise', item_added: 'New item', item_removed: 'Item removed',
  shrinkflation: 'Smaller size, same price', fee_added: 'New fee', fee_removed: 'Fee removed', policy_changed: 'Policy change',
}
const ACTION_ICON: Record<ActionOut['kind'], typeof Tag> = { match: ArrowLeftRight, promo: Tag, hold: Pause }
const SEV_LABEL = { high: 'Important', medium: 'Worth a look', low: 'Minor' } as const

function ChangeHeader({ change }: { change: ChangeOut }) {
  return (
    <div className="flex items-center gap-2 text-[0.8rem]">
      <Badge tone={severityTone(change.severity)} className={change.severity === 'high' ? '!bg-danger !text-white !ring-danger' : undefined}>{SEV_LABEL[change.severity]}</Badge>
      <span className="font-medium text-ink">{KIND_LABEL[change.kind] ?? change.kind}</span>
      <span className="truncate text-ink-3">{change.competitor_name}</span>
      <span className="tnum ml-auto shrink-0 text-ink-3">{timeAgo(change.detected_at)}</span>
    </div>
  )
}

export function PendingChangeCard({ change }: { change: ChangeOut }) {
  const [waiting, setWaiting] = useState(true)
  useEffect(() => { const t = setTimeout(() => setWaiting(false), 10000); return () => clearTimeout(t) }, [])
  const hover = useHoverContext({ element_id: `alert:change:${change.id}`, kind: 'alert', competitor: change.competitor_slug, product: change.product ?? undefined, label: change.summary })
  return (
    <article {...hover} className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
      <ChangeHeader change={change} />
      <p className="mt-1.5 text-[0.98rem] leading-snug text-ink">{change.summary}</p>
      {waiting && <p className="mt-2 text-[0.85rem] text-ink-3">Working out what to do…</p>}
    </article>
  )
}

export function AlertCard({ insight }: { insight: InsightOut }) {
  const { change } = insight
  const hover = useHoverContext({
    element_id: `alert:${insight.id}`, kind: 'alert', competitor: change.competitor_slug, product: change.product ?? undefined,
    date: change.detected_at, label: change.summary,
  })
  const demoSource = useStore((s) => insight.sources.some((src) => src.type === 'signal' && s.signals.some((x) => x.id === src.id && x.demo)))
  const anyPending = insight.actions.some((a) => a.status === 'awaiting_approval')
  const chosen = insight.actions.find((a) => a.status === 'approved')
  const fresh = Date.now() - new Date(change.detected_at).getTime() < 5 * 60_000

  const select = (a: ActionOut) =>
    api.select({ action_id: a.id }).then((r) => useStore.setState((s) => ({
      insights: s.insights.map((i) => (i.id === r.insight_id ? { ...i, actions: i.actions.map((x) => (x.id === r.id ? r : x)) } : i)),
    }))).catch((e) => toast(`Couldn't select that: ${e.message}`, 'error'))

  return (
    <article
      {...hover}
      className={cx(
        'rounded-xl border p-3.5',
        change.severity === 'high'
          ? 'border-[#E3A6B2] border-l-[5px] border-l-danger bg-danger-soft shadow-[0_8px_22px_-6px_rgb(216_48_45/0.22)]'
          : 'border-transparent bg-panel shadow-[var(--shadow-card)]',
        fresh && change.severity === 'high' && 'ring-2 ring-danger/20',
      )}
    >
      <ChangeHeader change={change} />
      <p className="mt-1.5 text-[0.98rem] font-medium leading-snug text-ink">{change.summary}</p>
      {insight.text && insight.text !== change.summary && <p className="mt-1 text-[0.92rem] leading-relaxed text-ink-2">{insight.text}</p>}
      {insight.connection && (
        <p className="mt-2 flex gap-2 rounded-lg bg-accent-soft px-2.5 py-2 text-[0.88rem] leading-snug text-ink">
          <Link2 size={14} strokeWidth={2} className="mt-[0.2em] shrink-0 text-accent" aria-hidden />
          <span>
            {insight.connection}
            {demoSource && <Badge className="ml-2 align-middle">sample data</Badge>}
          </span>
        </p>
      )}
      {insight.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {insight.actions.map((a) => {
            const Icon = a.status === 'approved' ? Check : ACTION_ICON[a.kind]
            return (
              <Button
                key={a.id}
                size="sm"
                variant="chip"
                disabled={anyPending || !!chosen || a.status === 'dismissed'}
                onClick={() => select(a)}
                className={cx(
                  a.status === 'awaiting_approval' && '!bg-amber-soft !text-amber !opacity-100',
                  a.status === 'approved' && '!bg-green-soft !text-green !opacity-100',
                  a.status === 'dismissed' && 'line-through',
                )}
              >
                <Icon size={13} strokeWidth={2} aria-hidden />{a.label}
              </Button>
            )
          })}
        </div>
      )}
      {chosen?.draft?.new_price != null && (
        <p className="tnum mt-2 text-[0.85rem] text-green">Applied: {chosen.draft.product} is now {money(chosen.draft.new_price)}</p>
      )}
    </article>
  )
}
