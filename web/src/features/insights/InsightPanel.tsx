import { AnimatePresence, motion } from 'framer-motion'
import { LoaderCircle } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import { AlertCard, PendingChangeCard } from '@/features/alerts/AlertCard'
import { ApprovalCard } from '@/features/alerts/ApprovalCard'
import { cx, Skeleton } from '@/lib/ui'
import { useStore } from '@/state/store'
import { PriceRequests } from '@/features/contact/PriceRequests'
import { SetupProgress } from '@/features/setup/Setup'
import { Composer } from './Composer'
import { QueryCard } from './QueryCard'
import { ResearchCard } from './ResearchCard'

type Entry = { key: string; at: number; node: ReactNode }

const enter = {
  initial: { opacity: 0, y: 12, filter: 'blur(4px)' },
  animate: { opacity: 1, y: 0, filter: 'blur(0px)' },
  exit: { opacity: 0, y: -12, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' as const } },
  transition: { duration: 0.3, ease: 'easeOut' as const },
}

/** Right column: type anything at the top; your answers, competitor alerts and research below, newest first. */
export function InsightPanel({ className }: { className?: string }) {
  const insights = useStore((s) => s.insights)
  const pending = useStore((s) => s.pendingChanges)
  const research = useStore((s) => s.research)
  const mentions = useStore((s) => s.mentions)
  const queries = useStore((s) => s.queries)
  const loaded = useStore((s) => s.loaded)
  const justApproved = useStore((s) => s.justApproved)
  const setupRunning = useStore((s) => s.setup.running)
  const hasContacts = useStore((s) => s.contacts.some((c) => c.status !== 'replied'))

  const approval = useMemo(() => {
    const all = insights.flatMap((i) => i.actions)
    return all.find((a) => a.status === 'awaiting_approval') ?? all.find((a) => a.id === justApproved && a.status === 'approved')
  }, [insights, justApproved])

  const entries = useMemo(() => {
    const out: Entry[] = []
    for (const q of queries) out.push({ key: `q${q.id}`, at: +new Date(q.at), node: <QueryCard q={q} /> })
    for (const c of pending) out.push({ key: `c${c.id}`, at: +new Date(c.detected_at), node: <PendingChangeCard change={c} /> })
    for (const i of insights) out.push({ key: `i${i.id}`, at: +new Date(i.change.detected_at), node: <AlertCard insight={i} /> })
    for (const r of research) out.push({ key: `r${r.id}`, at: +new Date(r.created_at), node: <ResearchCard card={r} /> })
    for (const m of mentions) {
      if (research.some((r) => r.name.toLowerCase() === m.entity.toLowerCase())) continue
      out.push({
        key: `m${m.entity}`, at: +new Date(m.at),
        node: (
          <article className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-accent">
              <LoaderCircle size={13} strokeWidth={2} className="animate-spin" aria-hidden /> Researching
            </div>
            <h3 className="mt-1 text-[1.05rem] font-semibold">{m.entity}</h3>
            <p className="mt-1 text-[0.92rem] text-ink-2">You mentioned them. Looking up where they are, what they charge and recent news…</p>
          </article>
        ),
      })
    }
    return out.sort((a, b) => b.at - a.at)
  }, [insights, pending, research, mentions, queries])

  return (
    <section className={cx('flex min-h-0 flex-col overflow-hidden rounded-xl border border-transparent bg-panel-2 shadow-[var(--shadow-card)]', className)}>
      <Composer />
      <div data-scroll-home className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-3">
        {setupRunning && <SetupProgress compact />}
        <PriceRequests />
        <AnimatePresence initial={false}>{approval && <ApprovalCard key={`ap${approval.id}`} action={approval} />}</AnimatePresence>
        {!loaded && entries.length === 0 ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)
        ) : entries.length === 0 && !hasContacts ? (
          <EmptyFeed />
        ) : (
          <AnimatePresence initial={false}>
            {entries.map((e) => (
              <motion.div key={e.key} layout="position" {...enter}>
                {e.node}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </section>
  )
}

function EmptyFeed() {
  const hasPrices = useStore((s) => s.our_menu.length > 0)
  const hasCompetitors = useStore((s) => s.competitors.length > 0)
  const steps = [
    { done: hasPrices, text: 'Tell me your prices', eg: '“our latte is $4.75, cappuccino $4.50”' },
    { done: hasCompetitors, text: 'Paste a competitor’s website', eg: 'their menu page works best' },
    { done: false, text: 'Ask anything', eg: '“who is undercutting me?”' },
  ]
  return (
    <div className="px-2 py-6">
      <p className="text-[0.95rem] font-medium text-ink">Nothing here yet.</p>
      <p className="mt-1 text-[0.9rem] text-ink-2">Answers, price alerts and research show up here as they happen.</p>
      <ol className="mt-5 space-y-3">
        {steps.map((s, i) => (
          <li key={s.text} className="flex gap-3">
            <span
              className={cx(
                'tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold',
                s.done ? 'bg-green-soft text-green' : 'bg-panel text-ink-2 ring-1 ring-line-2 ring-inset',
              )}
            >
              {s.done ? '✓' : i + 1}
            </span>
            <div>
              <p className={cx('text-[0.92rem]', s.done ? 'text-ink-3 line-through' : 'text-ink')}>{s.text}</p>
              <p className="text-[0.82rem] text-ink-3">{s.eg}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
