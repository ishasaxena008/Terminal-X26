import { useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { money, timeAgo } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { ActionOut, ChangeOut, InsightOut } from '@/lib/types'
import { Badge, Button, cx, severityTone } from '@/lib/ui'
import { toast, useStore } from '@/state/store'

const KIND_LABEL: Record<string, string> = {
  price_down: 'Price cut', price_up: 'Price rise', item_added: 'New item', item_removed: 'Item removed',
  shrinkflation: 'Shrinkflation', fee_added: 'New fee', fee_removed: 'Fee removed', policy_changed: 'Policy change',
}
const SEV_BAR: Record<string, string> = { high: 'bg-danger', medium: 'bg-amber', low: 'bg-ink-3' }
const ACTION_ICON: Record<ActionOut['kind'], string> = { match: '⇄', promo: '🏷', hold: '⏸' }

function ChangeHeader({ change }: { change: ChangeOut }) {
  return (
    <div className="flex items-center gap-2">
      <Badge tone={severityTone(change.severity)}>{change.severity.toUpperCase()}</Badge>
      <span className="text-sm font-semibold text-ink-2">{KIND_LABEL[change.kind] ?? change.kind}</span>
      <span className="text-sm text-ink-3">· {change.competitor_name}</span>
      <span className="ml-auto text-xs text-ink-3">{timeAgo(change.detected_at)}</span>
    </div>
  )
}

export function PendingChangeCard({ change }: { change: ChangeOut }) {
  const [waiting, setWaiting] = useState(true)
  useEffect(() => { const t = setTimeout(() => setWaiting(false), 10000); return () => clearTimeout(t) }, [])
  const hover = useHoverContext({ element_id: `alert:change:${change.id}`, kind: 'alert', competitor: change.competitor_slug, product: change.product ?? undefined, label: change.summary })
  return (
    <div {...hover} className="relative overflow-hidden rounded-xl border border-line bg-panel-2 p-3.5 pl-4.5">
      <span className={cx('absolute inset-y-0 left-0 w-1', SEV_BAR[change.severity])} />
      <ChangeHeader change={change} />
      <p className="mt-1.5 text-base leading-snug">{change.summary}</p>
      {waiting && <p className="mt-2 flex items-center gap-2 text-sm text-ink-3"><span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> Working out what to do…</p>}
    </div>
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
    }))).catch((e) => toast(`Couldn't select: ${e.message}`, 'error'))

  return (
    <div
      {...hover}
      className={cx(
        'relative overflow-hidden rounded-xl border bg-panel-2 p-3.5 pl-4.5',
        fresh && change.severity === 'high' ? 'border-danger/40 shadow-[0_0_0_1px_rgba(244,63,94,.15),0_8px_30px_-12px_rgba(244,63,94,.35)]' : 'border-line',
      )}
    >
      <span className={cx('absolute inset-y-0 left-0 w-1', SEV_BAR[change.severity])} />
      <ChangeHeader change={change} />
      <p className="mt-1.5 text-[1.05rem] font-medium leading-snug">{change.summary}</p>
      {insight.text && insight.text !== change.summary && <p className="mt-1 text-sm text-ink-2">{insight.text}</p>}
      {insight.connection && (
        <p className="mt-2 rounded-lg border border-accent/25 bg-accent/[0.06] px-2.5 py-1.5 text-sm text-accent">
          <span className="mr-1">🔗</span>{insight.connection}
          {demoSource && <Badge className="ml-2 align-middle !text-[0.62rem]">demo data</Badge>}
        </p>
      )}
      {insight.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {insight.actions.map((a) => (
            <Button
              key={a.id}
              size="sm"
              variant="chip"
              disabled={anyPending || !!chosen || a.status === 'dismissed'}
              onClick={() => select(a)}
              className={cx(
                'text-[0.82rem]',
                a.status === 'awaiting_approval' && '!border-amber/70 !bg-amber/15 !text-amber !opacity-100',
                a.status === 'approved' && '!border-green/70 !bg-green/15 !text-green !opacity-100',
                a.status === 'dismissed' && 'line-through',
              )}
            >
              <span>{ACTION_ICON[a.kind]}</span>{a.label}
              {a.status === 'approved' && ' ✓'}
            </Button>
          ))}
        </div>
      )}
      {chosen?.draft?.new_price != null && (
        <p className="mt-2 text-sm text-green">Applied: {chosen.draft.product} now {money(chosen.draft.new_price)}</p>
      )}
    </div>
  )
}
