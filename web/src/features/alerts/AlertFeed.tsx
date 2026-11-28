import { AnimatePresence, motion } from 'framer-motion'
import { type ReactNode, useMemo } from 'react'
import { ResearchCardView } from '@/app/slots'
import { Panel, Skeleton } from '@/lib/ui'
import { useStore } from '@/state/store'
import { AlertCard, PendingChangeCard } from './AlertCard'
import { ApprovalCard } from './ApprovalCard'

type Item = { key: string; at: number; node: ReactNode }

export function AlertFeed({ className }: { className?: string }) {
  const insights = useStore((s) => s.insights)
  const pending = useStore((s) => s.pendingChanges)
  const research = useStore((s) => s.research)
  const mentions = useStore((s) => s.mentions)
  const loaded = useStore((s) => s.loaded)
  const justApproved = useStore((s) => s.justApproved)

  const approval = useMemo(() => {
    const all = insights.flatMap((i) => i.actions)
    return all.find((a) => a.status === 'awaiting_approval') ?? all.find((a) => a.id === justApproved && a.status === 'approved')
  }, [insights, justApproved])

  const items = useMemo(() => {
    const out: Item[] = []
    for (const c of pending) out.push({ key: `c${c.id}`, at: +new Date(c.detected_at), node: <PendingChangeCard change={c} /> })
    for (const i of insights) out.push({ key: `i${i.id}`, at: +new Date(i.change.detected_at), node: <AlertCard insight={i} /> })
    for (const r of research) out.push({ key: `r${r.id}`, at: +new Date(r.created_at), node: <ResearchCardView card={r} /> })
    for (const m of mentions) {
      if (research.some((r) => r.name.toLowerCase() === m.entity.toLowerCase())) continue
      out.push({
        key: `m${m.entity}`, at: +new Date(m.at),
        node: (
          <div className="rounded-xl border border-accent/30 bg-accent/[0.04] p-3.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-accent">🎧 You mentioned…</span>
            <h3 className="mt-1 text-lg font-semibold">{m.entity}</h3>
            <p className="mt-1 flex items-center gap-2 text-sm text-ink-2"><span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" /> Researching: location, prices, news…</p>
          </div>
        ),
      })
    }
    return out.sort((a, b) => b.at - a.at)
  }, [insights, pending, research, mentions])

  return (
    <Panel title="Alerts & actions" className={className} bodyClassName="overflow-y-auto p-3 space-y-3">
      <AnimatePresence>{approval && <ApprovalCard key={`ap${approval.id}`} action={approval} />}</AnimatePresence>
      {!loaded ? (
        [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 w-full rounded-xl" />)
      ) : items.length === 0 ? (
        <p className="px-2 py-8 text-center text-ink-3">All quiet. Changes will appear here the moment a competitor moves.</p>
      ) : (
        <AnimatePresence initial={false}>
          {items.map((it) => (
            <motion.div
              key={it.key}
              layout
              initial={{ opacity: 0, x: 40, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 20 }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
            >
              {it.node}
            </motion.div>
          ))}
        </AnimatePresence>
      )}
    </Panel>
  )
}
