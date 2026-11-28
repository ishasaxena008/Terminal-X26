import { motion } from 'framer-motion'
import { Check, Clock, Mail, Megaphone } from 'lucide-react'
import { useState } from 'react'
import { api } from '@/lib/api'
import { money } from '@/lib/format'
import type { ActionOut } from '@/lib/types'
import { Button, cx } from '@/lib/ui'
import { toast, useStore } from '@/state/store'

function patch(a: ActionOut) {
  useStore.setState((s) => ({
    insights: s.insights.map((i) => (i.id === a.insight_id ? { ...i, actions: i.actions.map((x) => (x.id === a.id ? a : x)) } : i)),
  }))
}

/** "Awaiting approval" card, green once approved. Nothing changes without approval. */
export function ApprovalCard({ action }: { action: ActionOut }) {
  const [busy, setBusy] = useState(false)
  const approved = action.status === 'approved'
  const ourPrice = useStore((s) => s.our_menu.find((m) => m.product === action.draft?.product)?.price)
  const d = action.draft

  const run = (fn: 'approve' | 'deny') => {
    setBusy(true)
    api[fn](action.id)
      .then((a) => { patch(a); if (fn === 'approve') useStore.setState({ justApproved: a.id }); else toast('Dismissed. Nothing changed.', 'info') })
      .catch((e) => toast(`Couldn't ${fn}: ${e.message}`, 'error'))
      .finally(() => setBusy(false))
  }

  return (
    <motion.article
      layout="position"
      initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: -12, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' } }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={cx(
        'rounded-xl border p-4 shadow-[var(--shadow-raised)] transition-colors duration-300',
        approved ? 'border-green/30 bg-green-soft' : 'border-amber/35 bg-amber-soft',
      )}
    >
      <div className={cx('flex items-center gap-1.5 text-[0.8rem] font-medium', approved ? 'text-green' : 'text-amber')}>
        {approved ? <Check size={14} strokeWidth={2.25} aria-hidden /> : <Clock size={14} strokeWidth={2} aria-hidden />}
        {approved ? 'Approved and applied' : 'Waiting for your OK'}
      </div>
      <h3 className="mt-1 text-[1.1rem] font-semibold text-ink">{action.label}</h3>
      {d?.new_price != null && d.product && (
        <p className="tnum mt-1 text-[0.95rem] text-ink">
          {d.product}: {!approved && ourPrice != null && <span className="text-ink-3 line-through">{money(ourPrice)}</span>}{' '}
          <span className="font-semibold">{money(d.new_price)}</span>
        </p>
      )}
      {d?.promo_post && (
        <p className="mt-2.5 flex gap-2 rounded-lg bg-panel/80 px-3 py-2 text-[0.88rem] leading-snug text-ink-2">
          <Megaphone size={14} strokeWidth={1.75} className="mt-[0.2em] shrink-0" aria-hidden />{d.promo_post}
        </p>
      )}
      {d?.email && (
        <p className="mt-1.5 flex gap-2 whitespace-pre-line rounded-lg bg-panel/80 px-3 py-2 text-[0.88rem] leading-snug text-ink-2">
          <Mail size={14} strokeWidth={1.75} className="mt-[0.2em] shrink-0" aria-hidden />{d.email}
        </p>
      )}
      {!approved && (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="primary" disabled={busy} onClick={() => run('approve')}>Approve</Button>
          <Button variant="ghost" disabled={busy} onClick={() => run('deny')}>Not now</Button>
          <span className="ml-auto text-[0.78rem] text-ink-3">or say “approve”</span>
        </div>
      )}
    </motion.article>
  )
}
