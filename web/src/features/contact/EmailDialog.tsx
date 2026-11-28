import { AnimatePresence, motion } from 'framer-motion'
import { Check, Copy, ExternalLink, LoaderCircle, Mail, Send, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import type { ContactOut } from '@/lib/types'
import { Button, cx } from '@/lib/ui'
import { set, toast, useStore } from '@/state/store'

const STATUS: Record<ContactOut['status'], { label: string; cls: string }> = {
  no_email: { label: 'No public email', cls: 'text-ink-3' },
  draft: { label: 'Draft, not sent', cls: 'text-ink-2' },
  sent: { label: 'Sent, waiting for a reply', cls: 'text-accent' },
  failed: { label: 'Didn’t send', cls: 'text-danger' },
  replied: { label: 'Replied, prices added', cls: 'text-green' },
}
export const contactStatus = STATUS

/** Review, edit and send one price-request email. Nothing is sent without pressing Send. */
export function EmailDialog() {
  const id = useStore((s) => s.emailOpen)
  const c = useStore((s) => s.contacts.find((x) => x.id === s.emailOpen))
  const provider = useStore((s) => s.emailProvider)
  const from = useStore((s) => s.emailFrom)
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState<'send' | 'reply' | null>(null)
  const [copied, setCopied] = useState(false)
  const first = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!c) return
    setTo(c.to ?? ''); setSubject(c.subject); setBody(c.body); setReply('')
    setTimeout(() => first.current?.focus(), 50)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    if (!id) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ emailOpen: null }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [id])

  const close = () => set({ emailOpen: null })
  const patch = (x: ContactOut) => set((s) => ({ contacts: s.contacts.map((y) => (y.id === x.id ? x : y)) }))

  const send = () => {
    if (!c) return
    setBusy('send')
    api.contactSend(c.id, { to, subject, body })
      .then((x) => { patch(x); toast(`Sent to ${x.to}`, 'success') })
      .catch((e) => toast(e.message, 'error'))
      .finally(() => setBusy(null))
  }
  const saveReply = () => {
    if (!c || !reply.trim()) return
    setBusy('reply')
    api.contactReply(c.id, reply)
      .then((r) => { toast(`Added ${r.items.length} price${r.items.length === 1 ? '' : 's'} from ${c.competitor_name}`, 'success'); close() })
      .catch((e) => toast(e.message, 'error'))
      .finally(() => setBusy(null))
  }
  const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  const copy = () => navigator.clipboard.writeText(`To: ${to}\nSubject: ${subject}\n\n${body}`).then(() => {
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  })

  const field = 'w-full rounded-lg border border-line-2 bg-panel px-3 text-[0.92rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 focus:border-accent focus:shadow-[0_0_0_3px_rgb(45_73_193/0.12)]'
  const sentAlready = c?.status === 'sent' || c?.status === 'replied'

  return (
    <AnimatePresence>
      {c && (
        <motion.div
          key="scrim"
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink/25 px-4 pt-[8vh]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="email-title"
            initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -12, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' } }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="flex max-h-[84vh] w-full max-w-[40rem] flex-col overflow-hidden rounded-xl border border-transparent bg-panel shadow-[var(--shadow-pop)]"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
              <Mail size={17} strokeWidth={1.75} className="text-ink-2" aria-hidden />
              <div className="min-w-0 flex-1">
                <h2 id="email-title" className="truncate text-[1rem] font-semibold text-ink">Ask {c.competitor_name} for their prices</h2>
                <p className={cx('text-[0.8rem]', STATUS[c.status].cls)}>{STATUS[c.status].label}{c.error ? `: ${c.error}` : ''}</p>
              </div>
              <button onClick={close} aria-label="Close" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-2 hover:bg-ink/5 hover:text-ink">
                <X size={17} strokeWidth={1.75} aria-hidden />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4">
              <label className="block">
                <span className="mb-1 block text-[0.8rem] font-medium text-ink-2">To</span>
                <input ref={first} className={cx(field, 'h-10')} value={to} onChange={(e) => setTo(e.target.value)}
                  placeholder={c.status === 'no_email' ? 'No public email found. Add one if you know it.' : ''} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.8rem] font-medium text-ink-2">Subject</span>
                <input className={cx(field, 'h-10')} value={subject} onChange={(e) => setSubject(e.target.value)} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[0.8rem] font-medium text-ink-2">Message</span>
                <textarea className={cx(field, 'min-h-[15rem] resize-y py-2.5 leading-relaxed')} value={body} onChange={(e) => setBody(e.target.value)} />
              </label>

              {sentAlready && (
                <div className="rounded-lg bg-panel-2 p-3 ring-1 ring-line ring-inset">
                  <label className="block">
                    <span className="mb-1 block text-[0.85rem] font-medium text-ink">Got a reply? Paste it here</span>
                    <textarea className={cx(field, 'min-h-[5.5rem] resize-y py-2')} value={reply} onChange={(e) => setReply(e.target.value)}
                      placeholder="Latte is $4.95, cappuccino $4.75…" />
                  </label>
                  <Button size="sm" variant="primary" className="mt-2" disabled={!reply.trim() || busy === 'reply'} onClick={saveReply}>
                    {busy === 'reply' && <LoaderCircle size={14} className="animate-spin" aria-hidden />} Add their prices
                  </Button>
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
              {provider ? (
                <Button variant="primary" disabled={!to.includes('@') || busy === 'send'} onClick={send}>
                  {busy === 'send' ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Send size={15} strokeWidth={1.75} aria-hidden />}
                  {sentAlready ? 'Send again' : 'Send'}
                </Button>
              ) : null}
              <a
                href={to.includes('@') ? mailto : undefined}
                aria-disabled={!to.includes('@')}
                className={cx(
                  'inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-sm transition-[background-color,scale] duration-150 ease-out motion-safe:active:scale-[0.96]',
                  provider ? 'bg-panel text-ink shadow-[var(--shadow-card)] hover:bg-panel-2' : 'bg-ink font-medium text-white hover:bg-ink/85',
                  !to.includes('@') && 'pointer-events-none opacity-45',
                )}
              >
                <ExternalLink size={15} strokeWidth={1.75} aria-hidden /> Open in my email app
              </a>
              <Button variant="quiet" onClick={copy}>
                {copied ? <Check size={15} strokeWidth={2} aria-hidden /> : <Copy size={15} strokeWidth={1.75} aria-hidden />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <p className="w-full pt-1 text-[0.78rem] leading-relaxed text-ink-3">
                {provider
                  ? <>Sends from <span className="text-ink-2">{from}</span>. <button onClick={() => set({ settingsOpen: true })} className="cursor-pointer text-accent hover:underline">Change</button></>
                  : <>To send from here, <button onClick={() => set({ settingsOpen: true })} className="cursor-pointer font-medium text-accent hover:underline">add your email account</button> (free, takes a minute).</>}
              </p>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
