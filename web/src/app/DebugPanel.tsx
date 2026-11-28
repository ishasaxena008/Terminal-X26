import { AnimatePresence, motion } from 'framer-motion'
import { type FormEvent, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { reloadState } from '@/lib/ws'
import { Button } from '@/lib/ui'
import { startAsk } from '@/state/applyEvent'
import { get, set, toast, useStore } from '@/state/store'

const fail = (where: string) => (e: Error) => toast(`${where}: ${e.message}`, 'error')

function Row({ label, placeholder, onSubmit, presets }: { label: string; placeholder: string; onSubmit: (v: string) => void; presets: string[] }) {
  const [v, setV] = useState('')
  const submit = (e: FormEvent) => { e.preventDefault(); if (v.trim()) { onSubmit(v.trim()); setV('') } }
  return (
    <form onSubmit={submit} className="space-y-1.5">
      <label className="text-xs font-semibold uppercase tracking-wider text-ink-3">{label}</label>
      <div className="flex gap-2">
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder}
          className="min-w-0 flex-1 rounded-lg border border-line-2 bg-bg px-3 py-1.5 text-sm text-ink outline-none focus:border-accent" />
        <Button variant="primary" size="sm" type="submit">Send</Button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => <button key={p} type="button" onClick={() => onSubmit(p)} className="cursor-pointer rounded-md border border-line px-2 py-0.5 text-xs text-ink-2 hover:border-accent/50 hover:text-accent">{p}</button>)}
      </div>
    </form>
  )
}

/** Ctrl+Shift+D: the fallback if voice fails on stage or in the video. */
export function DebugPanel() {
  const open = useStore((s) => s.debugOpen)
  const competitors = useStore((s) => s.competitors)
  const listening = useStore((s) => s.listening)
  const hover = useStore((s) => s.hover)
  const mode = useStore((s) => s.mode)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); set({ debugOpen: !get().debugOpen }) }
      if (e.key === 'Escape' && get().debugOpen) set({ debugOpen: false })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ask = (q: string) => { startAsk(q); api.ask(q).catch((e) => { set({ askPending: null }); fail('ask')(e) }) }
  const ui = (c: string) => api.ui(c).catch(fail('ui'))
  const mention = (t: string) => api.mentions(t, 'debug').catch(fail('mentions'))
  const respond = (t: string) => api.select({ option_text: t }).catch(fail('select'))

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          initial={{ x: 440, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 440, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 36 }}
          className="fixed right-4 top-4 bottom-4 z-50 flex w-[420px] flex-col gap-4 overflow-y-auto rounded-2xl border border-line-2 bg-panel/95 p-5 shadow-2xl shadow-black/70 backdrop-blur"
          // keep the hover context: interacting with the panel must not change "this"
          onMouseEnter={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">Debug controls <span className="ml-1 text-xs font-normal text-ink-3">({mode})</span></h2>
            <button className="cursor-pointer text-ink-3 hover:text-ink" onClick={() => set({ debugOpen: false })}>✕</button>
          </div>
          <p className="-mt-2 text-xs text-ink-3">Hovering: <span className="text-accent">{hover?.label ?? 'nothing yet'}</span></p>

          <Row label="Ask (uses hover)" placeholder="why did this drop?" onSubmit={ask} presets={['Why did this drop?', 'Should I worry about them?', 'Compare these']} />
          <Row label="UI command" placeholder="show me Daily Grind over the last month" onSubmit={ui} presets={['Show me Daily Grind over the last month', 'Go back', 'Full screen the chart', 'Compare these']} />
          <Row label="Mention" placeholder="a new café called Pilot Coffee opened…" onSubmit={mention} presets={['Apparently a new café called Pilot Coffee opened near Dundas Square']} />
          <Row label="Respond to alert" placeholder="run the weekend promo" onSubmit={respond} presets={['Run the weekend promo', 'Match it', 'Hold']} />

          <div className="grid grid-cols-2 gap-2">
            <Button variant="success" onClick={() => api.approve().catch(fail('approve'))}>Approve</Button>
            <Button variant="danger" onClick={() => api.deny().then(() => reloadState()).catch(fail('deny'))}>Deny</Button>
            <Button onClick={() => api.briefing().catch(fail('briefing'))}>Briefing</Button>
            <Button onClick={() => api.listen(!listening).catch(fail('listen'))}>{listening ? 'Stop listening' : 'Start listening'}</Button>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wider text-ink-3">Force scan</label>
            <div className="flex flex-wrap gap-1.5">
              {competitors.map((c) => (
                <Button key={c.slug} size="sm" onClick={() => api.scan(c.slug).catch(fail('scan'))}>{c.name}</Button>
              ))}
            </div>
            {mode === 'mock' && <p className="text-xs text-ink-3">Mock mode: scanning Daily Grind plays the main scenario.</p>}
          </div>

          <Button
            variant="danger"
            onClick={() => api.reset().then(() => { set({ answer: null, askPending: null, justApproved: null, viewHistory: [] }); return reloadState() }).then(() => toast('Demo reset', 'success')).catch(fail('reset'))}
          >
            Reset demo
          </Button>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
