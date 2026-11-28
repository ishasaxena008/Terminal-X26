// useHoverContext: wrap any element so hovering it tells the backend what "this" means.
import { useCallback, useEffect, useRef } from 'react'
import { get, set } from '@/state/store'
import { api } from './api'
import type { HoverContext } from './types'

const DEBOUNCE_MS = 150

function commit(ctx: HoverContext) {
  const { hover } = get()
  if (hover?.element_id === ctx.element_id) return
  set({ prevHover: hover, hover: ctx })
  api.context(ctx).catch(() => {})
}

/**
 * Usage:
 *   const hover = useHoverContext({ element_id: 'cell:daily-grind:Latte', kind: 'price_cell', competitor: 'daily-grind', product: 'Latte', value: 3.95, label: 'Daily Grind latte $3.95' })
 *   return <td {...hover}>…</td>
 *
 * Spread the returned props on the element. It also sets `data-hover-id`, which point-and-ask
 * uses to draw rings and anchor answer bubbles.
 */
export function useHoverContext(ctx: HoverContext) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latest = useRef(ctx)
  latest.current = ctx

  useEffect(() => () => clearTimeout(timer.current), [])

  const onMouseEnter = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => commit(latest.current), DEBOUNCE_MS)
  }, [])
  const onMouseLeave = useCallback(() => clearTimeout(timer.current), [])

  return { onMouseEnter, onMouseLeave, 'data-hover-id': ctx.element_id }
}

/** Non-hook variant for charts (e.g. Person 6's timeline points rendered in a loop). */
export function postHover(ctx: HoverContext) { commit(ctx) }
