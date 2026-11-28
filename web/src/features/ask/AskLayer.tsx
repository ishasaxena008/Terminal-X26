import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useState } from 'react'
import { Badge } from '@/lib/ui'
import { set, useStore } from '@/state/store'

type Rect = { top: number; left: number; width: number; height: number }

function rectOf(id: string): Rect | null {
  const el = document.querySelector(`[data-hover-id="${CSS.escape(id)}"]`)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { top: r.top, left: r.left, width: r.width, height: r.height }
}

/** Re-measures the given element ids on scroll/resize/animation frames while mounted. */
function useRects(ids: string[]) {
  const [rects, setRects] = useState<(Rect | null)[]>([])
  const key = ids.join(',')
  useLayoutEffect(() => {
    if (!ids.length) { setRects([]); return }
    let raf = 0
    const tick = () => {
      setRects((prev) => {
        const next = ids.map(rectOf)
        return JSON.stringify(next) === JSON.stringify(prev) ? prev : next
      })
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return rects
}

const BUBBLE_W = 380

/**
 * Point-and-ask overlay: soft cyan rings on the hovered element(s) while an ask is pending,
 * then a speech-bubble answer anchored to `answer.anchor`, with source chips.
 * Works for any element that used useHoverContext (it finds them by data-hover-id).
 */
export function AskLayer() {
  const askPending = useStore((s) => s.askPending)
  const answer = useStore((s) => s.answer)
  const ringIds = askPending?.rings ?? answer?.rings ?? []
  const anchorId = answer?.anchor ?? answer?.rings[0] ?? null
  const rects = useRects(ringIds)
  const [anchor] = useRects(anchorId ? [anchorId] : [])

  // auto-dismiss the bubble
  useEffect(() => {
    if (!answer) return
    const t = setTimeout(() => set((s) => (s.answer?.id === answer.id ? { answer: null } : {})), 12000)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') set((s) => (s.answer?.id === answer.id ? { answer: null } : {})) }
    window.addEventListener('keydown', onKey)
    return () => { clearTimeout(t); window.removeEventListener('keydown', onKey) }
  }, [answer])

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1920
  const vh = typeof window !== 'undefined' ? window.innerHeight : 1080
  let bubblePos: { top: number; left: number; side: 'right' | 'left' | 'below' } | null = null
  if (answer) {
    if (anchor) {
      const right = anchor.left + anchor.width + 16
      if (right + BUBBLE_W < vw - 12) bubblePos = { top: Math.min(Math.max(12, anchor.top - 8), vh - 220), left: right, side: 'right' }
      else if (anchor.left - BUBBLE_W - 16 > 12) bubblePos = { top: Math.min(Math.max(12, anchor.top - 8), vh - 220), left: anchor.left - BUBBLE_W - 16, side: 'left' }
      else bubblePos = { top: Math.min(anchor.top + anchor.height + 12, vh - 220), left: Math.max(12, Math.min(anchor.left, vw - BUBBLE_W - 12)), side: 'below' }
    } else {
      bubblePos = { top: vh / 2 - 80, left: vw / 2 - BUBBLE_W / 2, side: 'below' }
    }
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-40">
      <AnimatePresence>
        {rects.map((r, i) => r && (
          <motion.div
            key={ringIds[i]}
            initial={{ opacity: 0, scale: 1.15 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="ask-ring absolute"
            style={{ top: r.top - 3, left: r.left - 3, width: r.width + 6, height: r.height + 6 }}
          >
            {askPending && i === 0 && (
              <span className="absolute -top-7 left-0 flex items-center gap-1.5 whitespace-nowrap rounded-md bg-accent px-2 py-0.5 text-xs font-semibold text-bg">
                <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-bg" /> thinking…
              </span>
            )}
          </motion.div>
        ))}
      </AnimatePresence>

      <AnimatePresence>
        {answer && bubblePos && (
          <motion.div
            key={answer.id}
            initial={{ opacity: 0, scale: 0.92, x: bubblePos.side === 'right' ? -10 : bubblePos.side === 'left' ? 10 : 0, y: bubblePos.side === 'below' ? -8 : 0 }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            className="pointer-events-auto absolute rounded-2xl border border-accent/50 bg-[#0d1b24]/95 p-4 shadow-2xl shadow-black/60 backdrop-blur"
            style={{ top: bubblePos.top, left: bubblePos.left, width: BUBBLE_W }}
            onClick={() => set({ answer: null })}
          >
            {bubblePos.side === 'right' && <span className="absolute -left-2 top-5 h-4 w-4 rotate-45 border-b border-l border-accent/50 bg-[#0d1b24]" />}
            {bubblePos.side === 'left' && <span className="absolute -right-2 top-5 h-4 w-4 rotate-45 border-r border-t border-accent/50 bg-[#0d1b24]" />}
            {answer.question && <p className="mb-1.5 text-sm italic text-ink-3">“{answer.question}”</p>}
            <p className="text-lg leading-snug text-ink">{answer.answer}</p>
            {answer.sources?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {answer.sources.map((s) => <Badge key={`${s.type}-${s.id}`} tone="accent" title={s.label} className="max-w-full"><span>{s.type === 'signal' ? '📰' : s.type === 'change' ? '↕' : '•'}</span><span className="truncate">{s.label}</span></Badge>)}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
