import { AnimatePresence, motion } from 'framer-motion'
import { ArrowDown, ArrowUp, Mail, Phone, Plus, X } from 'lucide-react'
import { memo } from 'react'
import { money, pct } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { GridCell, GridColumn } from '@/lib/types'
import { cx, Panel, Skeleton } from '@/lib/ui'
import { cellKey, openEmailForCompetitor, set, toast, useStore } from '@/state/store'

function showCallNotice(name: string) {
  toast(`Calling isn't connected in this model—this is the button for calling ${name} to request their missing prices.`, 'info', 5500)
}

const RECENT_MS = 10 * 60_000

const Cell = memo(function Cell({ cell, col, product }: { cell: GridCell | undefined; col: GridColumn; product: string }) {
  const key = cellKey(col.slug, product)
  const elementId = `cell:${col.slug}:${product}`
  const flashing = useStore((s) => (s.flashing[key] ?? 0) > Date.now())
  const highlighted = useStore((s) => s.highlight?.key === key)
  const hover = useHoverContext({
    element_id: elementId, kind: 'price_cell', competitor: col.is_us ? 'us' : col.slug, product,
    value: cell?.price ?? undefined, date: cell?.changed_at ?? undefined,
    label: cell?.price != null
      ? `${col.name} ${product.toLowerCase()} ${money(cell.price)}${cell.prev_price != null ? ` (was ${money(cell.prev_price)})` : ''}`
      : `${col.name} ${product.toLowerCase()} (data unavailable)`,
  })

  if (!cell || cell.price == null) {
    return (
      <td {...hover} data-cell={key} className={cx('border-b border-line px-2 py-1 text-right text-ink-3/70', col.is_us && 'bg-panel-2')}>
        {col.is_us ? '–' : (
          <div className="inline-flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <span className="mr-1 text-[0.76rem] text-ink-3/70">–</span>
            <button
              type="button"
              onClick={() => showCallNotice(col.name)}
              title={`Call ${col.name} for ${product} price`}
              aria-label={`Call ${col.name} for ${product} price`}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-line bg-panel text-ink-2 transition-colors hover:border-[#1F4E79] hover:text-[#1F4E79]"
            >
              <Phone size={12} strokeWidth={1.85} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => openEmailForCompetitor(col.slug, col.name, product)}
              title={`Email ${col.name} for ${product} price`}
              aria-label={`Email ${col.name} for ${product} price`}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-line bg-panel text-ink-2 transition-colors hover:border-[#1F4E79] hover:text-[#1F4E79]"
            >
              <Mail size={12} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </div>
        )}
      </td>
    )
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
          ? 'Type your own prices in the box on the right, for example “our latte is $4.75, cappuccino $4.50”. Then paste a competitor’s website and Watchdog reads their menu.'
          : !hasCompetitors
            ? 'Paste a competitor’s website or menu link into the box on the right. Watchdog reads their prices and lines them up against yours.'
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
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.76rem] text-ink-3">
              <span><span className="font-medium text-green">Green</span> = cheapest</span>
              <span><span className="font-medium text-danger">−%</span> = below you</span>
              <span className="hidden sm:inline">Click a row to chart</span>
            </span>
          )}
          <button
            type="button"
            onClick={() => set({ addCompetitorOpen: true })}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-line-2 bg-panel px-2.5 text-[0.78rem] font-medium text-[#1F4E79] transition-colors duration-150 hover:border-[#1F4E79] hover:bg-accent-soft"
          >
            <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
            Add competitor
          </button>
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
              <tr
                key={p}
                onClick={() => set((s) => ({ view: { ...s.view, product: p } }))}
                title={`Click to view ${p} price history`}
                className={cx('cursor-pointer transition-colors duration-150 hover:bg-panel-2/70', view.product === p && 'bg-accent-soft/60')}
              >
                <td className="whitespace-nowrap border-b border-line px-4 py-0.5 text-[0.92rem] text-ink">
                  {p}
                  {sizeOf(p) && <span className="ml-1.5 text-[0.75rem] text-ink-3">{sizeOf(p)} oz</span>}
                </td>
                {shown.map((c) => <Cell key={c.slug} col={c} product={p} cell={byKey.get(cellKey(c.slug, p))} />)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!empty && unpriced.length > 0 && (
        <div className="border-t border-line bg-panel-2/40 px-4 py-3">
          <p className="mb-2 text-[0.8rem] font-medium text-ink-2">
            Data unavailable online — reach out to ask for prices:
          </p>
          <ul className="space-y-1.5">
            {unpriced.map((c) => (
              <li key={c.slug} className="flex flex-wrap items-center justify-between gap-2 text-[0.84rem]">
                <span className="font-medium text-ink">{c.name}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => showCallNotice(c.name)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line-2 bg-panel px-2.5 text-[0.78rem] font-medium text-ink transition-colors hover:border-[#1F4E79] hover:text-[#1F4E79]"
                  >
                    <Phone size={12} strokeWidth={1.85} aria-hidden="true" />
                    Call
                  </button>
                  <button
                    type="button"
                    onClick={() => openEmailForCompetitor(c.slug, c.name)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-line-2 bg-panel px-2.5 text-[0.78rem] font-medium text-ink transition-colors hover:border-[#1F4E79] hover:text-[#1F4E79]"
                  >
                    <Mail size={12} strokeWidth={1.85} aria-hidden="true" />
                    Email
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}
