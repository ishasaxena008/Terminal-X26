import type { UiAction } from '@/lib/types'
import { cellKey, DEFAULT_VIEW, get, resolveProduct, resolveSlug, set, toast, type ViewState } from './store'

function push(next: Partial<ViewState>) {
  const { view, viewHistory } = get()
  set({ view: { ...view, ...next }, viewHistory: [...viewHistory, view].slice(-30) })
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? n : null
}

/** Executes a voice `ui_action` (filter, zoom, compare, open, back, fullscreen, highlight). */
export function applyUiAction(a: UiAction) {
  const p = a.params ?? {}
  switch (a.action) {
    case 'filter': {
      const next: Partial<ViewState> = {}
      if ('competitor' in p) next.competitor = p.competitor ? resolveSlug(p.competitor) : null
      const product = resolveProduct(p.product)
      if (product) next.product = product
      const days = num(p.days)
      if (days) next.days = days
      next.compare = null
      push(next)
      break
    }
    case 'zoom': {
      const days = num(p.days) ?? (p.direction === 'out' ? get().view.days * 2 : Math.max(7, Math.round(get().view.days / 2)))
      push({ days, fullscreen: (p.target as ViewState['fullscreen']) ?? get().view.fullscreen })
      break
    }
    case 'compare': {
      let slugs = Array.isArray(p.competitors) ? (p.competitors as unknown[]).map(resolveSlug).filter(Boolean) as string[] : []
      if (!slugs.length) {
        const { hover, prevHover } = get()
        slugs = [hover?.competitor, prevHover?.competitor].map(resolveSlug).filter(Boolean) as string[]
        const rings = [hover?.element_id, prevHover?.element_id].filter(Boolean) as string[]
        if (rings.length) set({ askPending: { rings, since: Date.now() } })
      }
      push({ compare: [...new Set(slugs)], competitor: null })
      break
    }
    case 'open': {
      const target = (p.target ?? p.panel ?? p.competitor ?? null) as string | null
      push({ open: target ? (resolveSlug(target) ?? target) : null })
      break
    }
    case 'fullscreen': {
      const target = ((p.target as string) || 'timeline') === 'grid' ? 'grid' : 'timeline'
      const on = p.on === false ? null : target
      push({ fullscreen: get().view.fullscreen === on && p.on === undefined ? null : on })
      break
    }
    case 'back': {
      const { viewHistory } = get()
      if (!viewHistory.length) set({ view: DEFAULT_VIEW })
      else set({ view: viewHistory[viewHistory.length - 1], viewHistory: viewHistory.slice(0, -1) })
      break
    }
    case 'highlight': {
      const slug = resolveSlug(p.competitor)
      const product = resolveProduct(p.product)
      if (slug && product) highlightCell(slug, product)
      else if (slug) set({ highlight: { key: `card:${slug}`, until: Date.now() + 5000 } })
      break
    }
  }
  if (a.toast) toast(a.toast, 'ui')
}

export function highlightCell(slug: string, product: string) {
  const key = cellKey(slug, product)
  set({ highlight: { key, until: Date.now() + 6000 } })
  requestAnimationFrame(() => {
    document.querySelector(`[data-cell="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
  })
  setTimeout(() => {
    if (get().highlight?.key === key) set({ highlight: null })
  }, 6000)
}
