import { Mail } from 'lucide-react'
import { cx } from '@/lib/ui'
import { set, useStore } from '@/state/store'
import { contactStatus } from './EmailDialog'

/** Feed card: places that don't publish prices, with a drafted email for each. */
export function PriceRequests() {
  const contacts = useStore((s) => s.contacts)
  if (!contacts.length) return null
  const open = contacts.filter((c) => c.status !== 'replied')
  if (!open.length) return null
  const withEmail = open.filter((c) => c.to).length
  return (
    <article className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-accent">
        <Mail size={13} strokeWidth={2} aria-hidden /> Ask for prices
      </div>
      <p className="mt-1 text-[0.95rem] leading-snug text-ink">
        {open.length} place{open.length === 1 ? ' doesn’t' : 's don’t'} publish prices online.
        {withEmail ? ` I drafted an email to ${withEmail === open.length ? 'each' : `${withEmail}`}; review and send when you’re ready.` : ' None list a public email.'}
      </p>
      <ul className="mt-2.5 divide-y divide-line">
        {open.map((c) => (
          <li key={c.id}>
            <button
              onClick={() => set({ emailOpen: c.id })}
              className="flex w-full cursor-pointer items-center gap-2 py-2 text-left transition-colors duration-150 hover:bg-panel-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.9rem] text-ink">{c.competitor_name}</span>
                <span className={cx('block truncate text-[0.78rem]', contactStatus[c.status].cls)}>
                  {c.to ? `${contactStatus[c.status].label} · ${c.to}` : contactStatus[c.status].label}
                </span>
              </span>
              <span className="shrink-0 text-[0.82rem] font-medium text-accent">
                {c.status === 'sent' ? 'Add reply' : c.to ? 'Review' : 'Add email'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </article>
  )
}
