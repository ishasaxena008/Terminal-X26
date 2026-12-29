// useHoverContext: wrap any element so hovering or pointing at it captures its exact context.
import { useCallback, useEffect, useRef } from 'react'
import { get, set } from '@/state/store'
import { api } from './api'
import type { HoverContext } from './types'

const registry = new Map<string, HoverContext>()
let pointerX = -1
let pointerY = -1
let listening = false

function ensurePointerListener() {
  if (listening || typeof window === 'undefined') return
  listening = true
  window.addEventListener(
    'pointermove',
    (e) => {
      pointerX = e.clientX
      pointerY = e.clientY
    },
    { passive: true },
  )
}

function commit(ctx: HoverContext | null) {
  const { hover } = get()
  if (ctx === null) {
    if (hover !== null) set({ prevHover: hover, hover: null })
    return
  }
  registry.set(ctx.element_id, ctx)
  if (hover?.element_id === ctx.element_id && hover.value === ctx.value && hover.label === ctx.label) return
  set({ prevHover: hover, hover: ctx })
  api.context(ctx).catch(() => {})
}

/** Reads the exact DOM element under the current mouse coordinates right now.
 *  Called when the user holds Space so point-and-ask never uses a stale or debounced target. */
export function capturePointerHover(): HoverContext | null {
  ensurePointerListener()
  if (pointerX >= 0 && pointerY >= 0 && typeof document !== 'undefined') {
    const hit = document.elementFromPoint(pointerX, pointerY)
    const target = hit?.closest<HTMLElement>('[data-hover-id]')
    const id = target?.getAttribute('data-hover-id')
    if (id && registry.has(id)) {
      const ctx = registry.get(id)!
      commit(ctx)
      return ctx
    }
    // Cursor is over empty/non-data space: do not accidentally reuse an old element.
    commit(null)
    return null
  }
  return get().hover
}

/**
 * Usage:
 *   const hover = useHoverContext({ element_id: 'cell:daily-grind:Latte', kind: 'price_cell', competitor: 'daily-grind', product: 'Latte', value: 3.95, label: 'Daily Grind latte $3.95' })
 *   return <td {...hover}>…</td>
 *
 * Spread the returned props on the element. It also sets `data-hover-id`, which point-and-ask
 * uses to capture the exact target under the pointer, draw rings, and anchor answer bubbles.
 */
export function useHoverContext(ctx: HoverContext) {
  const latest = useRef(ctx)
  latest.current = ctx

  useEffect(() => {
    ensurePointerListener()
    registry.set(ctx.element_id, ctx)
    return () => {
      if (registry.get(ctx.element_id) === latest.current) registry.delete(ctx.element_id)
    }
  }, [ctx])

  const onMouseEnter = useCallback(() => {
    commit(latest.current)
  }, [])
  const onMouseLeave = useCallback(() => {
    const cur = get().hover
    if (cur?.element_id === latest.current.element_id) {
      set({ prevHover: cur, hover: null })
    }
  }, [])

  return { onMouseEnter, onMouseLeave, 'data-hover-id': ctx.element_id }
}

/** Non-hook variant for charts (e.g. timeline points rendered in a loop). */
export function postHover(ctx: HoverContext) {
  ensurePointerListener()
  commit(ctx)
}
