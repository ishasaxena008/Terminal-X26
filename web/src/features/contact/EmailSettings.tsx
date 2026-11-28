import { AnimatePresence, motion } from 'framer-motion'
import { Check, ExternalLink, LoaderCircle, Mail, Send, Trash2, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import type { EmailAccountOut } from '@/lib/types'
import { Button, cx } from '@/lib/ui'
import { set, toast, useStore } from '@/state/store'

const field = 'h-10 w-full rounded-lg border border-line-2 bg-panel px-3 text-[0.92rem] text-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-ink-3 focus:border-accent focus:shadow-[0_0_0_3px_rgb(45_73_193/0.12)] disabled:opacity-60'

/** Email settings: send price requests from the owner's own account (app password over SMTP, or free Brevo). */
export function EmailSettings() {
  const open = useStore((s) => s.settingsOpen)
  const bizName = useStore((s) => s.business?.name ?? '')
  const [acct, setAcct] = useState<EmailAccountOut | null>(null)
  const [editing, setEditing] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [mode, setMode] = useState<'smtp' | 'brevo'>('smtp')
  const [host, setHost] = useState('')
  const [port, setPort] = useState('587')
  const [help, setHelp] = useState<string | null>(null)
  const [known, setKnown] = useState(true)
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tested, setTested] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null); setTested(null); setPassword('')
    api.emailAccount().then((a) => {
      setAcct(a); setEditing(!a.configured)
      setEmail(a.email ?? ''); setName(a.display_name ?? bizName); setMode(a.provider ?? 'smtp')
      setHost(a.smtp_host ?? ''); setPort(String(a.smtp_port ?? 587)); setHelp(a.help_url ?? null)
    }).catch(() => setEditing(true))
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') set({ settingsOpen: false }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, bizName])

  // fill in the server for Gmail / Outlook / Yahoo / iCloud as the address is typed
  useEffect(() => {
    if (mode !== 'smtp' || !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return
    const t = setTimeout(() => api.emailAccountGuess(email).then((g) => {
      setKnown(!!g.smtp_host)
      if (g.smtp_host) { setHost(g.smtp_host); setPort(String(g.smtp_port ?? 587)) }
      setHelp(g.help_url)
    }).catch(() => {}), 300)
    return () => clearTimeout(t)
  }, [email, mode])

  const close = () => set({ settingsOpen: false })
  const save = (e: FormEvent) => {
    e.preventDefault()
    setBusy('save'); setError(null)
    api.emailAccountSave({
      email: email.trim(), password, provider: mode, display_name: name.trim() || undefined,
      ...(mode === 'smtp' && host ? { smtp_host: host.trim(), smtp_port: Number(port) || 587 } : {}),
    })
      .then((a) => { setAcct(a); setEditing(false); setPassword(''); toast(`Emails will be sent from ${a.email}`, 'success') })
      .catch((err) => setError(err.message))
      .finally(() => setBusy(null))
  }
  const test = () => {
    setBusy('test'); setError(null)
    api.emailAccountTest().then((r) => setTested(r.to)).catch((err) => setError(err.message)).finally(() => setBusy(null))
  }
  const remove = () => {
    setBusy('remove')
    api.emailAccountDelete().then(() => { setAcct(null); setEditing(true); setPassword(''); toast('Email account removed', 'info') })
      .catch((err) => setError(err.message)).finally(() => setBusy(null))
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center bg-ink/25 px-4 pt-[8vh]"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}
        >
          <motion.div
            role="dialog" aria-modal="true" aria-labelledby="settings-title"
            initial={{ opacity: 0, y: 12, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -12, filter: 'blur(4px)', transition: { duration: 0.15, ease: 'easeOut' } }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="flex max-h-[84vh] w-full max-w-[32rem] flex-col overflow-hidden rounded-xl border border-transparent bg-panel shadow-[var(--shadow-pop)]"
          >
            <header className="flex items-center gap-3 border-b border-line px-5 py-3.5">
              <Mail size={17} strokeWidth={1.75} className="text-ink-2" aria-hidden />
              <div className="min-w-0 flex-1">
                <h2 id="settings-title" className="text-[1rem] font-semibold text-ink">Email settings</h2>
                <p className="text-[0.8rem] text-ink-3">Price requests go out from your own email, and replies come back to it.</p>
              </div>
              <button onClick={close} aria-label="Close" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-ink-2 hover:bg-ink/5 hover:text-ink">
                <X size={17} strokeWidth={1.75} aria-hidden />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              {acct?.configured && !editing ? (
                <div>
                  <div className="flex items-center gap-3 rounded-lg bg-green-soft px-3.5 py-3">
                    <Check size={16} strokeWidth={2.25} className="shrink-0 text-green" aria-hidden />
                    <div className="min-w-0">
                      <p className="truncate text-[0.95rem] font-medium text-ink">{acct.display_name ? `${acct.display_name} <${acct.email}>` : acct.email}</p>
                      <p className="text-[0.8rem] text-ink-2">{acct.provider === 'brevo' ? 'via Brevo' : `via ${acct.smtp_host}:${acct.smtp_port}`}</p>
                    </div>
                  </div>
                  {tested && <p className="mt-3 text-[0.88rem] text-green">Test email sent to {tested}. Check your inbox.</p>}
                  {error && <p className="mt-3 text-[0.88rem] leading-relaxed text-danger">{error}</p>}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="ghost" disabled={!!busy} onClick={test}>
                      {busy === 'test' ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Send size={15} strokeWidth={1.75} aria-hidden />}
                      Send me a test
                    </Button>
                    <Button variant="ghost" disabled={!!busy} onClick={() => { setEditing(true); setTested(null) }}>Use a different account</Button>
                    <Button variant="quiet" disabled={!!busy} onClick={remove} className="ml-auto text-danger hover:text-danger">
                      <Trash2 size={15} strokeWidth={1.75} aria-hidden /> Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={save} className="space-y-3">
                  <label className="block">
                    <span className="mb-1 block text-[0.8rem] font-medium text-ink-2">Your email</span>
                    <input className={field} type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@gmail.com" disabled={!!busy} />
                  </label>
                  <label className="block">
                    <span className="mb-1 flex items-baseline justify-between gap-2 text-[0.8rem] font-medium text-ink-2">
                      {mode === 'brevo' ? 'Brevo API key' : 'App password'}
                      {mode === 'smtp' && help && (
                        <a href={help} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-normal text-accent hover:underline">
                          Get one <ExternalLink size={11} strokeWidth={2} aria-hidden />
                        </a>
                      )}
                    </span>
                    <input className={field} type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off"
                      placeholder={mode === 'brevo' ? 'xkeysib-…' : '16-character app password'} disabled={!!busy} />
                    {mode === 'smtp' && (
                      <span className="mt-1 block text-[0.78rem] leading-relaxed text-ink-3">
                        Gmail, Outlook, Yahoo and iCloud need an app password (made in your account’s security settings), not your normal password.
                        It’s stored only in SignalGrid’s database on this computer.
                      </span>
                    )}
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[0.8rem] font-medium text-ink-2">Name on the email</span>
                    <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={bizName || 'Your business'} disabled={!!busy} />
                  </label>

                  {mode === 'smtp' && (!known || host) && (
                    <details className="group" open={!known}>
                      <summary className="cursor-pointer text-[0.82rem] text-ink-2 hover:text-ink">
                        {known ? `Mail server: ${host}:${port}` : 'Mail server (needed for this address)'}
                      </summary>
                      <div className="mt-2 grid grid-cols-[1fr_6rem] gap-2">
                        <input className={field} value={host} onChange={(e) => setHost(e.target.value)} placeholder="smtp.yourhost.com" aria-label="SMTP server" disabled={!!busy} />
                        <input className={field} value={port} onChange={(e) => setPort(e.target.value)} inputMode="numeric" aria-label="Port" disabled={!!busy} />
                      </div>
                    </details>
                  )}

                  {error && <p className="text-[0.88rem] leading-relaxed text-danger">{error}</p>}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button type="submit" variant="primary" disabled={!!busy || !email || !password}>
                      {busy === 'save' && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
                      {busy === 'save' ? 'Checking…' : 'Check and save'}
                    </Button>
                    {acct?.configured && <Button variant="quiet" onClick={() => setEditing(false)} disabled={!!busy}>Cancel</Button>}
                    <button
                      type="button"
                      onClick={() => { setMode(mode === 'smtp' ? 'brevo' : 'smtp'); setError(null) }}
                      className={cx('ml-auto cursor-pointer text-[0.8rem] text-ink-3 hover:text-ink')}
                    >
                      {mode === 'smtp' ? 'Use a free Brevo key instead' : 'Use my email’s app password instead'}
                    </button>
                  </div>
                  <p className="text-[0.75rem] text-ink-3">Saving only checks the login. Nothing is sent until you press Send on an email.</p>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
