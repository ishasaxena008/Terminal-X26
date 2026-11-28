import { Globe, LoaderCircle, Plus } from 'lucide-react'
import { api } from '@/lib/api'
import { distance, money } from '@/lib/format'
import { useHoverContext } from '@/lib/hover'
import type { ResearchCard as Card } from '@/lib/types'
import { Button } from '@/lib/ui'
import { toast, useStore } from '@/state/store'
import { submitQuery } from './Composer'

/** A business you mentioned (typed "research X", or said while listening), researched on the web. */
export function ResearchCard({ card }: { card: Card }) {
  const hover = useHoverContext({ element_id: `research:${card.id}`, kind: 'research_card', competitor: card.name, label: `Research on ${card.name}` })
  const tracked = useStore((s) => s.competitors.some((c) => c.name.toLowerCase() === card.name.toLowerCase()))
  const prices = Array.isArray(card.prices) ? (card.prices as { product?: string; price?: number }[]) : []
  const busy = card.status === 'researching'

  const track = () => {
    const site = card.news?.find((n) => n.url && !/vertexaisearch|google\./.test(n.url))?.url
    if (site) void submitQuery(`track ${card.name} ${site}`)
    else api.addCompetitor({ name: card.name }).then(() => toast(`Added ${card.name}. Paste their menu link to get prices.`, 'success')).catch((e) => toast(e.message, 'error'))
  }

  return (
    <article {...hover} className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-accent">
        {busy ? <LoaderCircle size={13} strokeWidth={2} className="animate-spin" aria-hidden /> : <Globe size={13} strokeWidth={2} aria-hidden />}
        {busy ? 'Researching' : card.status === 'not_found' ? 'Mentioned' : 'Researched'}
      </div>
      <h3 className="mt-1 text-[1.05rem] font-semibold text-ink">
        {card.name}
        {card.distance_m != null && <span className="ml-1.5 text-sm font-normal text-ink-3">{distance(card.distance_m)} away</span>}
      </h3>
      <p className="mt-1 text-[0.92rem] leading-relaxed text-ink-2">
        {busy ? 'Looking up where they are, what they charge and recent news…' : card.summary}
      </p>
      {prices.length > 0 && (
        <p className="tnum mt-1.5 text-[0.88rem] text-ink-2">{prices.map((p) => `${p.product} ${money(p.price)}`).join(' · ')}</p>
      )}
      {card.news?.length > 0 && (
        <ul className="mt-2 space-y-1">
          {card.news.slice(0, 3).map((n, i) => (
            <li key={`${n.url}-${i}`} className="truncate text-[0.85rem]">
              {n.url
                ? <a className="text-ink hover:text-accent hover:underline" href={n.url} target="_blank" rel="noreferrer">{n.headline}</a>
                : <span className="text-ink">{n.headline}</span>}
              {n.source && n.source !== n.headline && <span className="text-ink-3"> · {n.source}</span>}
            </li>
          ))}
        </ul>
      )}
      {card.status === 'ready' && !tracked && (
        <Button size="sm" variant="chip" className="mt-3" onClick={track}>
          <Plus size={14} strokeWidth={2} aria-hidden /> Track them
        </Button>
      )}
    </article>
  )
}
