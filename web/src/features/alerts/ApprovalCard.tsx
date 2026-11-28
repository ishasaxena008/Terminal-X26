import { motion } from 'framer-motion'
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

/** Amber "awaiting approval" card → green once approved. Nothing changes without approval. */
export function ApprovalCard({ action }: { action: ActionOut }) {
  const [busy, setBusy] = useState(false)
  const approved = action.status === 'approved'
  const ourPrice = useStore((s) => s.our_menu.find((m) => m.product === action.draft?.product)?.price)
  const d = action.draft

  const run = (fn: 'approve' | 'deny') => {
    setBusy(true)
    api[fn](action.id)
      .then((a) => { patch(a); if (fn === 'approve') useStore.setState({ justApproved: a.id }); else toast('Dismissed. Nothing changed.', 'info') })
      .catch((e) => toast(`${fn} failed: ${e.message}`, 'error'))
      .finally(() => setBusy(false))
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: -12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.98 }}
      className={cx(
        'rounded-xl border-2 p-4 transition-colors duration-500',
        approved ? 'border-green/70 bg-green/10' : 'border-amber/70 bg-amber/10',
      )}
    >
      <div className={cx('text-xs font-bold uppercase tracking-[0.14em]', approved ? 'text-green' : 'text-amber')}>
        {approved ? '✓ Approved and applied' : '⏳ Awaiting your approval'}
      </div>
      <h3 className="mt-1 text-xl font-semibold">{action.label}</h3>
      {d?.new_price != null && d.product && (
        <p className="tnum mt-1.5 text-base">
          {d.product}: {!approved && ourPrice != null && <span className="text-ink-3 line-through">{money(ourPrice)}</span>}{' '}
          <span className={cx('font-bold', approved ? 'text-green' : 'text-amber')}>{money(d.new_price)}</span>
        </p>
      )}
      {d?.promo_post && <p className="mt-2 rounded-lg bg-black/25 px-3 py-2 text-sm text-ink-2">📣 {d.promo_post}</p>}
      {d?.email && <p className="mt-1.5 rounded-lg bg-black/25 px-3 py-2 text-sm text-ink-2">✉️ {d.email}</p>}
      {!approved && (
        <div className="mt-3 flex gap-2">
          <Button variant="success" disabled={busy} onClick={() => run('approve')}>Approve</Button>
          <Button variant="danger" disabled={busy} onClick={() => run('deny')}>Deny</Button>
          <span className="ml-auto self-center text-xs text-ink-3">or say “Approve” / “Cancel”</span>
        </div>
      )}
    </motion.div>
  )
}
