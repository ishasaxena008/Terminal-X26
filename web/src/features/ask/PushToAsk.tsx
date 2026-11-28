// Point-and-ask without VoiceOS: hover something, HOLD SPACE, say the question, let go.
// Uses the browser's own speech recognition (Chrome/Edge). The answer appears in AskLayer's bubble.
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { startAsk } from '@/state/applyEvent'
import { set, toast } from '@/state/store'

type Rec = {
  continuous: boolean; interimResults: boolean; lang: string
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null
  start(): void; stop(): void
}
const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec }
const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)
}

// "show me X over the last month", "go back", "full screen the chart", "compare these" drive the dashboard
const UI_COMMAND = /^(please\s+)?(show( me)?|go back|back|undo|full ?screen|exit full ?screen|zoom|compare|filter|open|close)\b/i

// alert responses and approvals, same words as VoiceOS: "run the weekend promo", "match it", "hold", "approve", "cancel"
const RESPOND = /^(please\s+)?(run|match|hold|go with|do the|let'?s do)\b/i
const APPROVE = /^(approve|approved|yes,? do it|do it|confirm)\b/i
const DENY = /^(cancel|deny|not now|no,? don'?t)\b/i
const fail = (what: string) => (e: Error) => toast(`Couldn’t ${what}: ${e.message}`, 'error')

function ask(q: string) {
  const t = q.trim()
  if (APPROVE.test(t)) { api.approve().catch(fail('approve')); return }
  if (DENY.test(t)) { api.deny().catch(fail('cancel')); return }
  if (RESPOND.test(t)) { api.select({ option_text: t }).catch(fail('pick that option')); return }
  if (UI_COMMAND.test(q.trim())) {
    api.ui(q).catch(() => toast('Couldn’t change the view. Is the backend running?', 'error'))
    return
  }
  startAsk(q)
  api.ask(q).catch(() => { set({ askPending: null }); toast('Couldn’t get an answer. Is the backend running?', 'error') })
}

export function PushToAsk() {
  const [on, setOn] = useState(false)
  const [heard, setHeard] = useState('')
  const rec = useRef<Rec | null>(null)
  const text = useRef('')

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typing(e.target) || rec.current) return
      e.preventDefault()
      if (!Ctor) { toast('Hold-to-ask needs Chrome or Edge.', 'error'); return }
      text.current = ''
      const r = new Ctor()
      r.continuous = true
      r.interimResults = true
      r.lang = 'en-US'
      r.onresult = (ev) => {
        let all = ''
        for (let i = 0; i < ev.results.length; i++) all += ev.results[i][0].transcript
        text.current = all.trim()
        setHeard(text.current)
      }
      r.onerror = (ev) => { if (ev.error !== 'no-speech' && ev.error !== 'aborted') toast(`Microphone: ${ev.error}`, 'error') }
      r.onend = () => {
        rec.current = null
        setOn(false)
        const q = text.current
        setHeard('')
        if (q) ask(q)
      }
      rec.current = r
      setOn(true)
      try { r.start() } catch { rec.current = null; setOn(false) }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !rec.current) return
      e.preventDefault()
      rec.current.stop()   // onend sends the question
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  }, [])

  if (!on) return null
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-white shadow-[var(--shadow-pop)]">
      <span className="mr-2 inline-block h-2 w-2 animate-pulse-dot rounded-full bg-[#E43D3A]" />
      <span className="font-medium">Listening</span>
      <span className="ml-2 opacity-80">{heard || 'ask about what you’re pointing at, then let go of space'}</span>
    </div>
  )
}
