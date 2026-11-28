// Research page: everything Watchdog heard or was asked to look into, and what research found.
import { ListenButton } from '@/features/insights/ListenButton'
import { ResearchCard } from '@/features/insights/ResearchCard'
import { timeAgo } from '@/lib/format'
import { cx } from '@/lib/ui'
import { useStore } from '@/state/store'

const NOTES = [
  { h: 'Where research looks', p: 'Public menu pages, maps listings and local news. Sites that ask not to be crawled are skipped.' },
  { h: 'What it never does', p: 'It never contacts a business, posts anything or changes your prices. Tracking someone new needs your click.' },
  { h: 'What gets saved', p: 'The business name, when it came up, and the sources found. Never the conversation itself.' },
]

export function ResearchPage() {
  const research = useStore((s) => s.research)
  const mentions = useStore((s) => s.mentions)
  const listening = useStore((s) => s.listening)

  return (
    <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(340px,30%)] gap-4 overflow-auto p-4">
      <div className="flex min-w-0 flex-col gap-4">
        <section
          className={cx(
            'flex items-center gap-4 rounded-xl border px-5 py-3.5 text-[0.95rem]',
            listening ? 'border-[#93C7BC] bg-[#D4EAE5] text-[#173B3B]' : 'border-line bg-panel text-ink-2',
          )}
        >
          <span aria-hidden className={cx('h-2.5 w-2.5 shrink-0 rounded-full', listening ? 'animate-pulse-dot bg-[#E43D3A]' : 'bg-ink-3')} />
          <p className="min-w-0 flex-1">
            <b className={listening ? 'text-[#005A5A]' : 'text-ink'}>{listening ? 'Listening is on.' : 'Listening is off.'}</b>{' '}
            It's opt-in and always shown up top. Transcripts are thrown away; only business names and what research finds are kept.
          </p>
          <ListenButton />
        </section>

        {research.length === 0 ? (
          <section className="rounded-xl bg-panel px-6 py-8 text-center shadow-[var(--shadow-card)]">
            <h2 className="font-[family-name:var(--font-display)] text-[1.5rem] font-extrabold text-[#152A32]">Nothing researched yet</h2>
            <p className="mx-auto mt-2 max-w-[52ch] text-ink-2">
              Turn on listening and mention a café, or type “research Pilot Coffee” in the box on Overview. Results land here within a minute.
            </p>
          </section>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] items-start gap-4">
            {research.map((c) => <ResearchCard key={c.id} card={c} />)}
          </div>
        )}

        <section className="grid grid-cols-3 gap-6 rounded-xl bg-panel px-6 py-5 shadow-[var(--shadow-card)]">
          {NOTES.map((n) => (
            <div key={n.h}>
              <h3 className="text-[1.02rem] font-semibold">{n.h}</h3>
              <p className="mt-1.5 text-[0.92rem] leading-relaxed text-ink-2">{n.p}</p>
            </div>
          ))}
        </section>
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        <section className="rounded-xl bg-panel px-5 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">Mention log <span className="ml-1 text-sm font-normal text-ink-3">names only, no transcripts</span></h2>
          {mentions.length === 0 && research.length === 0 && <p className="mt-2 text-sm text-ink-3">No businesses mentioned yet.</p>}
          <ul className="mt-1">
            {(mentions.length ? mentions.map((m) => ({ k: `${m.entity}-${m.at}`, name: m.entity, src: m.source, at: m.at }))
              : research.map((r) => ({ k: `r${r.id}`, name: r.name, src: 'research', at: r.created_at })))
              .map((m) => (
                <li key={m.k} className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-b-0">
                  <span className="truncate">{m.name}</span>
                  <span className="tnum shrink-0 text-[0.82rem] text-ink-3">{m.src}, {timeAgo(m.at)}</span>
                </li>
              ))}
          </ul>
        </section>
        <section className="rounded-xl bg-panel px-5 py-4 shadow-[var(--shadow-card)]">
          <h2 className="text-[1.05rem] font-semibold">Ask out loud</h2>
          <p className="mt-1.5 text-[0.95rem] leading-relaxed text-ink-2">
            Point at a research card, hold <kbd className="rounded border border-line bg-panel-2 px-1.5 text-[0.8rem]">Space</kbd> and ask, for example “Are they a threat to me?”
          </p>
        </section>
      </aside>
    </main>
  )
}
