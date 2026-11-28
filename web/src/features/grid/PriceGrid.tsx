import { AnimatePresence, motion } from 'framer-motion'
import { memo } from 'react'
import { money, pct } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { GridCell, GridColumn } from '@/lib/types'
import { Badge, cx, Panel, Skeleton } from '@/lib/ui'
import { cellKey, useStore } from '@/state/store'

const RECENT_MS = 10 * 60_000

const Cell = memo(function Cell({ cell, col }: { cell: GridCell | undefined; col: GridColumn }) {
  const product = cell?.product ?? ''
  const key = cellKey(col.slug, product)
  const elementId = `cell:${col.slug}:${product}`
  const flashing = useStore((s) => (s.flashing[key] ?? 0) > Date.now())
  const highlighted = useStore((s) => s.highlight?.key === key)
  const compared = useStore((s) => !!s.view.compare?.includes(col.slug))
  const hover = useHoverContext({
    element_id: elementId, kind: 'price_cell', competitor: col.is_us ? 'us' : col.slug, product,
    value: cell?.price ?? undefined, date: cell?.changed_at ?? undefined,
    label: `${col.name} ${product.toLowerCase()} ${money(cell?.price)}${cell?.prev_price != null ? ` (was ${money(cell.prev_price)})` : ''}`,
  })

  if (!cell || cell.price == null) {
    return <td {...hover} data-cell={key} className="px-3 py-2.5 text-center text-ink-3">—</td>
  }
  const recent = !!cell.changed_at && Date.now() - new Date(cell.changed_at).getTime() < RECENT_MS
  const changed = cell.prev_price != null && cell.prev_price !== cell.price && (recent || flashing)
  const down = changed && cell.price < cell.prev_price!
  const delta = cell.delta_pct
  return (
    <td {...hover} data-cell={key} className={cx('px-1 py-0.5', compared && 'bg-accent/5')}>
      <div
        className={cx(
          'relative flex items-center justify-end gap-2 rounded-lg px-2.5 py-1.5 transition-colors',
          cell.cheapest && 'bg-green/10 ring-1 ring-green/40',
          col.is_us && 'bg-accent/5',
          flashing && 'animate-flash',
          highlighted && 'highlight-ring',
        )}
      >
        {cell.source === 'phone' && <span className="text-xs" title="Collected by phone">📞</span>}
        <span className="tnum flex items-center gap-1.5 text-xs">
          {changed && <span className="text-ink-3 line-through">{money(cell.prev_price)}</span>}
          {!col.is_us && delta != null && Math.abs(delta) >= 0.5 && (
            <span className={delta < 0 ? 'text-danger/90' : 'text-ink-3'}>{pct(delta)}</span>
          )}
        </span>
        {changed && <span className={cx('text-base font-bold', down ? 'text-danger' : 'text-amber')}>{down ? '↓' : '↑'}</span>}
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={cell.price}
            initial={{ y: -10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 10, opacity: 0 }}
            className={cx('tnum text-xl font-semibold', cell.cheapest ? 'text-green' : 'text-ink', changed && down && 'text-danger')}
          >
            {money(cell.price)}
          </motion.span>
        </AnimatePresence>
      </div>
    </td>
  )
})

export function PriceGrid({ className }: { className?: string }) {
  const grid = useStore((s) => s.grid)
  const view = useStore((s) => s.view)
  const loaded = useStore((s) => s.loaded)

  if (!loaded || !grid) {
    return (
      <Panel title="Price grid" className={className} bodyClassName="p-4 space-y-2">
        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-11 w-full" />)}
      </Panel>
    )
  }

  const columns = view.competitor
    ? grid.columns.filter((c) => c.is_us || c.slug === view.competitor)
    : view.compare?.length
      ? grid.columns.filter((c) => c.is_us || view.compare!.includes(c.slug))
      : grid.columns
  const byKey = new Map(grid.cells.map((c) => [cellKey(c.slug, c.product), c]))
  const sizeOf = (p: string) => grid.cells.find((c) => c.product === p && c.size_oz)?.size_oz

  return (
    <Panel
      title="Price grid"
      className={className}
      bodyClassName="overflow-auto"
      actions={
        <div className="flex items-center gap-2 text-xs text-ink-3">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-green/40 ring-1 ring-green/60" /> cheapest
          <span className="ml-2">📞 by phone</span>
          {view.competitor && <Badge tone="accent">filtered</Badge>}
        </div>
      }
    >
      {grid.products.length === 0 ? (
        <p className="p-6 text-ink-3">No prices yet. The first scan will fill this in.</p>
      ) : (
        <table className="w-full border-separate border-spacing-y-0 text-left">
          <thead className="sticky top-0 z-10 bg-panel">
            <tr>
              <th className="px-4 py-1.5 text-sm font-medium text-ink-3">Product</th>
              {columns.map((c) => (
                <th key={c.slug} className={cx('px-3 py-1.5 text-right text-sm font-semibold', c.is_us ? 'text-accent' : 'text-ink-2')}>
                  {c.is_us ? 'Us' : c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.products.map((p) => (
              <tr key={p} className={cx('transition-colors hover:bg-white/[0.02]', view.product === p && 'bg-accent/[0.03]')}>
                <td className="whitespace-nowrap px-4 py-0.5 text-base font-medium">
                  {p}
                  {sizeOf(p) && <span className="ml-1.5 text-xs font-normal text-ink-3">{sizeOf(p)}oz</span>}
                </td>
                {columns.map((c) => <Cell key={c.slug} col={c} cell={byKey.get(cellKey(c.slug, p))} />)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}
