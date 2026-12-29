import { Mail, Phone } from 'lucide-react'
import { cx } from '@/lib/ui'
import { set, toast, useStore } from '@/state/store'
import { contactStatus } from './EmailDialog'

/** Feed card: places where pricing data is unavailable online, with side-by-side Call and Email actions. */
export function PriceRequests() {
  const contacts = useStore((s) => s.contacts)
  if (!contacts.length) return null
  const open = contacts.filter((c) => c.status !== 'replied')
  if (!open.length) return null
  const withEmail = open.filter((c) => c.to).length
  return (
    <article className="rounded-xl border border-transparent bg-panel p-3.5 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-1.5 text-[0.75rem] font-medium text-accent">
        <Mail size={13} strokeWidth={2} aria-hidden /> Ask for missing prices
      </div>
      <p className="mt-1 text-[0.95rem] leading-snug text-ink">
        {open.length} place{open.length === 1 ? ' doesn’t' : 's don’t'} publish prices online.
        {withEmail ? ` Call or review the drafted email to ${withEmail === open.length ? 'each' : `${withEmail}`}.` : ' Call or add an email to reach out.'}
      </p>
      <ul className="mt-2.5 divide-y divide-line">
        {open.map((c) => (
          <li key={c.id} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <span className="block truncate text-[0.9rem] font-medium text-ink">{c.competitor_name}</span>
              <span className={cx('block truncate text-[0.78rem]', contactStatus[c.status].cls)}>
                {c.to ? `${contactStatus[c.status].label} · ${c.to}` : contactStatus[c.status].label}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => toast(`Calling isn't connected in this model—this is the button for calling ${c.competitor_name ?? 'this business'} to request their missing prices.`, 'info', 5500)}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line-2 bg-panel px-2 text-[0.78rem] font-medium text-ink transition-colors hover:border-[#1F4E79] hover:text-[#1F4E79]"
              >
                <Phone size={12} strokeWidth={1.85} aria-hidden="true" />
                Call
              </button>
              <button
                type="button"
                onClick={() => set({ emailOpen: c.id })}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-line-2 bg-panel px-2 text-[0.78rem] font-medium text-[#1F4E79] transition-colors hover:border-[#1F4E79] hover:bg-accent-soft"
              >
                <Mail size={12} strokeWidth={1.85} aria-hidden="true" />
                {c.status === 'sent' ? 'Reply' : 'Email'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </article>
  )
}
