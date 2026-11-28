import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowUp, Phone, X } from 'lucide-react'
import { memo } from 'react'
import { money, pct } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { GridCell, GridColumn } from '@/lib/types'
import { cx, Panel, Skeleton } from '@/lib/ui'
import { cellKey, set, useStore } from '@/state/store'

const RECENT_MS = 10 * 60_000

const Cell = memo(function Cell({ cell, col }: { cell: GridCell | undefined; col: GridColumn }) {
  const product = cell?.product ?? ''
  const key = cellKey(col.slug, product)
  const elementId = `cell:${col.slug}:${product}`
  const flashing = useStore((s) => (s.flashing[key] ?? 0) > Date.now())
  const highlighted = useStore((s) => s.highlight?.key === key)
  const hover = useHoverContext({
    element_id: elementId, kind: 'price_cell', competitor: col.is_us ? 'us' : col.slug, product,
    value: cell?.price ?? undefined, date: cell?.changed_at ?? undefined,
    label: `${col.name} ${product.toLowerCase()} ${money(cell?.price)}${cell?.prev_price != null ? ` (was ${money(cell.prev_price)})` : ''}`,
  })

  if (!cell || cell.price == null) {
    return <td {...hover} data-cell={key} className={cx('border-b border-line px-3 py-2 text-right text-ink-3/60', col.is_us && 'bg-panel-2')}>–</td>
  }
  const recent = !!cell.changed_at && Date.now() - new Date(cell.changed_at).getTime() < RECENT_MS
  const changed = cell.prev_price != null && cell.prev_price !== cell.price && (recent || flashing)
  const down = changed && cell.price < cell.prev_price!
  const delta = cell.delta_pct
  return (
    <td {...hover} data-cell={key} className={cx('border-b border-line px-1 py-0.5', col.is_us && 'bg-panel-2')}>
      <div
        className={cx(
          'flex items-center justify-end gap-2 rounded-md px-2 py-1.5',
          flashing && 'animate-flash',
          highlighted && 'highlight-ring',
        )}
      >
        {cell.source === 'phone' && <Phone size={12} strokeWidth={1.75} className="text-ink-3" aria-label="Collected by phone" />}
        <span className="tnum flex items-center gap-1.5 text-[0.78rem]">
          {changed && <span className="text-ink-3 line-through">{money(cell.prev_price)}</span>}
          {!col.is_us && delta != null && Math.abs(delta) >= 0.5 && (
            <span className={delta < 0 ? 'text-danger' : 'text-ink-3'}>{pct(delta)}</span>
          )}
        </span>
        {changed && (down
          ? <ArrowDown size={14} strokeWidth={2.25} className="text-danger" aria-label="dropped" />
          : <ArrowUp size={14} strokeWidth={2.25} className="text-amber" aria-label="rose" />)}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={cell.price}
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className={cx(
              'tnum font-mono text-[0.95rem]',
              changed && down ? 'font-medium text-danger' : cell.cheapest && !col.is_us ? 'font-medium text-green' : 'text-ink',
              col.is_us && 'font-medium',
            )}
          >
            {money(cell.price)}
          </motion.span>
        </AnimatePresence>
      </div>
    </td>
  )
})

function Empty({ hasPrices, hasCompetitors }: { hasPrices: boolean; hasCompetitors: boolean }) {
  return (
    <div className="flex h-full flex-col items-start justify-center gap-1.5 px-6 py-10">
      <p className="text-[1rem] font-medium text-ink">
        {!hasPrices && !hasCompetitors ? 'Your price comparison will show up here.' : !hasCompetitors ? 'Now add a competitor.' : 'No prices found yet.'}
      </p>
      <p className="max-w-md text-[0.92rem] leading-relaxed text-ink-2">
        {!hasPrices
          ? 'Type your own prices in the box on the right, for example “our latte is $4.75, cappuccino $4.50”. Then paste a competitor’s website and SignalGrid reads their menu.'
          : !hasCompetitors
            ? 'Paste a competitor’s website or menu link into the box on the right. SignalGrid reads their prices and lines them up against yours.'
            : 'The first check of each competitor fills this in. If it stays empty, paste a direct link to their menu page.'}
      </p>
    </div>
  )
}

export function PriceGrid({ className }: { className?: string }) {
  const grid = useStore((s) => s.grid)
  const view = useStore((s) => s.view)
  const loaded = useStore((s) => s.loaded)
  const hasPrices = useStore((s) => s.our_menu.length > 0)
  const competitors = useStore((s) => s.competitors)

  if (!loaded) {
    return (
      <Panel title="Prices" className={className} bodyClassName="p-4 space-y-2">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}
      </Panel>
    )
  }

  const focusName = view.competitor ? competitors.find((c) => c.slug === view.competitor)?.name ?? view.competitor : null
  const columns = !grid ? [] : view.competitor
    ? grid.columns.filter((c) => c.is_us || c.slug === view.competitor)
    : view.compare?.length
      ? grid.columns.filter((c) => c.is_us || view.compare!.includes(c.slug))
      : grid.columns
  const priced = new Set((grid?.cells ?? []).map((c) => c.slug))
  const shown = columns.filter((c) => c.is_us || priced.has(c.slug))
  const unpriced = competitors.filter((c) => !priced.has(c.slug) && (!view.competitor || c.slug === view.competitor))
  const byKey = new Map((grid?.cells ?? []).map((c) => [cellKey(c.slug, c.product), c]))
  const sizeOf = (p: string) => grid?.cells.find((c) => c.product === p && c.size_oz)?.size_oz
  const products = grid?.products ?? []
  const empty = products.length === 0 || (shown.length <= 1 && !hasPrices)

  return (
    <Panel
      title={focusName ? `Prices · ${focusName}` : 'Prices'}
      className={className}
      bodyClassName="overflow-auto"
      actions={
        <>
          {!empty && (
            <span className="hidden items-center gap-3 text-[0.78rem] text-ink-3 md:flex">
              <span><span className="font-medium text-green">Green</span> is the cheapest</span>
              <span><span className="text-danger">−5%</span> is how far below you</span>
            </span>
          )}
          {(view.competitor || view.compare) && (
            <button
              onClick={() => set((s) => ({ viewHistory: [...s.viewHistory, s.view].slice(-20), view: { ...s.view, competitor: null, compare: null } }))}
              className="flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[0.8rem] text-ink-2 transition-colors duration-150 hover:bg-ink/5 hover:text-ink"
            >
              <X size={13} strokeWidth={2} aria-hidden /> Show all
            </button>
          )}
        </>
      }
    >
      {empty ? <Empty hasPrices={hasPrices} hasCompetitors={competitors.length > 0} /> : (
        <table className="w-full border-separate border-spacing-0 text-left">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr>
              <th className="border-b border-line px-4 py-2 text-[0.8rem] font-medium text-ink-3">Item</th>
              {shown.map((c) => (
                <th key={c.slug} className={cx('max-w-[11rem] truncate border-b border-line px-3 py-2 text-right text-[0.8rem] font-medium', c.is_us ? 'bg-panel-2 text-ink' : 'text-ink-2')} title={c.name}>
                  {c.is_us ? 'You' : c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p} className={cx('transition-colors duration-150 hover:bg-panel-2/60', view.product === p && 'bg-accent-soft/40')}>
                <td className="whitespace-nowrap border-b border-line px-4 py-0.5 text-[0.92rem] text-ink">
                  {p}
                  {sizeOf(p) && <span className="ml-1.5 text-[0.75rem] text-ink-3">{sizeOf(p)} oz</span>}
                </td>
                {shown.map((c) => <Cell key={c.slug} col={c} cell={byKey.get(cellKey(c.slug, p))} />)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!empty && unpriced.length > 0 && (
        <p className="px-4 py-3 text-[0.82rem] leading-relaxed text-ink-3">
          No prices published online for {unpriced.map((c) => c.name).join(', ')}.
          {' '}Paste a menu link in the box on the right to add one.
        </p>
      )}
    </Panel>
  )
}
