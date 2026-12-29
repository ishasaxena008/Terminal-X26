import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useLayoutEffect, useState } from 'react'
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
 * Point-and-ask overlay: an outline on the hovered element(s) on the hovered element(s) while an ask is pending,
 * then a speech-bubble answer anchored to `answer.anchor`, with source chips.
 * Works for any element that used useHoverContext (it finds them by data-hover-id).
 */
export function AskLayer() {
  const askTarget = useStore((s) => s.askTarget)
  const askPending = useStore((s) => s.askPending)
  const answer = useStore((s) => s.answer)
  const ringIds = askTarget
    ? [askTarget.element_id]
    : askPending?.rings ?? answer?.rings ?? []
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
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            className="ask-ring absolute"
            style={{ top: r.top - 3, left: r.left - 3, width: r.width + 6, height: r.height + 6 }}
          >
            {askTarget && i === 0 && (
              <span className="absolute -top-7 left-0 flex items-center gap-1.5 whitespace-nowrap rounded-md bg-[#1F4E79] px-2 py-0.5 text-xs font-medium text-white shadow-sm">
                Captured
              </span>
            )}
            {!askTarget && askPending && i === 0 && (
              <span className="absolute -top-7 left-0 flex items-center gap-1.5 whitespace-nowrap rounded-md bg-ink px-2 py-0.5 text-xs font-medium text-white">
                <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-white" /> Looking into it…
              </span>
            )}
          </motion.div>
        ))}
      </AnimatePresence>

      <AnimatePresence>
        {answer && bubblePos && (
          <motion.div
            key={answer.id}
            initial={{ opacity: 0, filter: 'blur(4px)', x: bubblePos.side === 'right' ? -8 : bubblePos.side === 'left' ? 8 : 0, y: bubblePos.side === 'below' ? -8 : 0 }}
            animate={{ opacity: 1, filter: 'blur(0px)', x: 0, y: 0 }}
            exit={{ opacity: 0, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' } }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="pointer-events-auto absolute cursor-pointer rounded-xl bg-[#152A32] p-4 text-white shadow-[0_16px_40px_-8px_rgb(21_42_50/0.45)]"
            style={{ top: bubblePos.top, left: bubblePos.left, width: BUBBLE_W }}
            onClick={() => set({ answer: null })}
          >
            {answer.question && <p className="mb-1.5 text-[0.85rem] text-white/65">You asked: “{answer.question}”</p>}
            <p className="text-[1rem] leading-relaxed text-white">{answer.answer}</p>
            {answer.sources?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {answer.sources.map((s) => (
                  <span key={`${s.type}-${s.id}`} title={s.label} className="inline-flex max-w-full items-center rounded-md bg-white/10 px-1.5 py-0.5 text-[0.75rem] text-white/85 ring-1 ring-white/20 ring-inset">
                    <span className="truncate">{s.label}</span>
                  </span>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
