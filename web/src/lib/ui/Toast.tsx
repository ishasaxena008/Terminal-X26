import { AnimatePresence, motion } from 'framer-motion'
import { useStore, type Toast as T } from '@/state/store'
import { cx } from './cx'

const styles: Record<T['kind'], string> = {
  voice: 'border-accent/50 bg-[#0c1d24] text-accent',
  ui: 'border-line-2 bg-panel text-ink',
  error: 'border-danger/50 bg-[#25121a] text-danger',
  info: 'border-line-2 bg-panel text-ink-2',
  success: 'border-green/50 bg-[#0d221c] text-green',
}

/** Renders the global toast queue. Fire toasts with `toast(text, kind)` from '@/state/store'. */
export function Toaster() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className={cx('rounded-xl border px-4 py-2.5 text-base font-medium shadow-2xl shadow-black/50 backdrop-blur', styles[t.kind])}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
