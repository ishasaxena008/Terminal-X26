import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, Check, Info, Mic } from 'lucide-react'
import { useStore, type Toast as T } from '@/state/store'
import { cx } from './cx'

const icon: Record<T['kind'], typeof Info> = { voice: Mic, ui: Info, error: AlertCircle, info: Info, success: Check }
const tone: Record<T['kind'], string> = {
  voice: 'text-accent', ui: 'text-ink-2', error: 'text-danger', info: 'text-ink-2', success: 'text-green',
}

/** Renders the global toast queue. Fire toasts with `toast(text, kind)` from '@/state/store'. */
export function Toaster() {
  const toasts = useStore((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => {
          const I = icon[t.kind]
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -12, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' } }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              className="flex max-w-[34rem] items-center gap-2.5 rounded-xl border border-transparent bg-panel px-4 py-2.5 text-[0.95rem] text-ink shadow-[var(--shadow-pop)]"
            >
              <I size={16} strokeWidth={2} className={cx('shrink-0', tone[t.kind])} aria-hidden />
              {t.text}
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
