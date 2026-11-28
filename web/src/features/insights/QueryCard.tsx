import { AlertCircle, Globe, Search, Store, Tag } from 'lucide-react'
import type { QueryOut } from '@/lib/types'
import { cx } from '@/lib/ui'
import { set, useStore, type QueryEntry } from '@/state/store'

const KIND: Record<QueryOut['kind'], { label: string; icon: typeof Globe; tone: string }> = {
  answer: { label: 'Answer', icon: Search, tone: 'text-ink-3' },
  tracked: { label: 'Now tracking', icon: Store, tone: 'text-accent' },
  menu: { label: 'Your prices', icon: Tag, tone: 'text-green' },
  research: { label: 'Research started', icon: Search, tone: 'text-accent' },
  error: { label: 'Couldn’t do that', icon: AlertCircle, tone: 'text-danger' },
}

function host(url: string) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '')
    return h === 'vertexaisearch.cloud.google.com' ? null : h
  } catch { return null }
}

export function QueryCard({ q }: { q: QueryEntry }) {
  const r = q.result
  const kind = r ? KIND[r.kind] ?? KIND.answer : null
  const Icon = kind?.icon
  const compName = useStore((s) => (r?.competitor ? s.competitors.find((c) => c.slug === r.competitor)?.name : undefined))

  return (
    <article className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
      <p className="text-[0.85rem] text-ink-2">{q.text}</p>

      {q.status === 'pending' && (
        <div className="mt-3 space-y-2" aria-busy>
          <div className="h-3 w-11/12 animate-pulse rounded bg-line/80" />
          <div className="h-3 w-3/4 animate-pulse rounded bg-line/80" />
        </div>
      )}
      {q.status === 'failed' && <p className="mt-2 text-[0.95rem] text-danger">That request failed. Try again.</p>}

      {r && kind && Icon && (
        <>
          <div className={cx('mt-2.5 flex items-center gap-1.5 text-[0.75rem] font-medium', kind.tone)}>
            <Icon size={13} strokeWidth={2} aria-hidden />
            {kind.label}
            {r.kind === 'tracked' && compName && <span className="text-ink-3">· {compName}</span>}
            {r.offline && <span className="font-normal text-ink-3">· from tracked data only</span>}
          </div>
          <p className="mt-1 text-[0.98rem] leading-relaxed text-ink">{r.text}</p>
          {r.bullets.length > 0 && (
            <ul className="mt-2 space-y-1">
              {r.bullets.map((b) => (
                <li key={b} className="flex gap-2 text-[0.92rem] leading-snug text-ink-2">
                  <span aria-hidden className="mt-[0.55em] h-1 w-1 shrink-0 rounded-full bg-ink-3" />
                  <span className="tnum">{b}</span>
                </li>
              ))}
            </ul>
          )}
          {r.kind === 'tracked' && r.competitor && (
            <button
              onClick={() => set((s) => ({ viewHistory: [...s.viewHistory, s.view].slice(-20), view: { ...s.view, competitor: r.competitor!, compare: null } }))}
              className="mt-2.5 cursor-pointer text-[0.85rem] font-medium text-accent hover:underline"
            >
              Show only {compName ?? 'them'} in the grid
            </button>
          )}
          {r.sources.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
              {r.sources.map((s, i) => {
                const h = s.url ? host(s.url) : null
                const label = s.label && s.label !== s.url ? s.label : h ?? 'source'
                return s.url ? (
                  <a
                    key={`${s.url}-${i}`}
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    title={s.url}
                    className="inline-flex max-w-full items-center gap-1 rounded-md bg-panel-2 px-1.5 py-0.5 text-[0.75rem] text-ink-2 ring-1 ring-line ring-inset transition-colors duration-150 hover:text-accent"
                  >
                    <Globe size={11} strokeWidth={2} aria-hidden className="shrink-0" />
                    <span className="truncate">{label}</span>
                  </a>
                ) : (
                  <span key={`${label}-${i}`} className="inline-flex max-w-full items-center rounded-md bg-panel-2 px-1.5 py-0.5 text-[0.75rem] text-ink-2 ring-1 ring-line ring-inset">
                    <span className="truncate">{label}</span>
                  </span>
                )
              })}
            </div>
          )}
        </>
      )}
    </article>
  )
}
