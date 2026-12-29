// Built-in point-and-ask voice integration: point at anything, HOLD SPACE, say the question, let go.
// Captures the exact element under the mouse pointer at the moment Space is pressed.
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { capturePointerHover } from '@/lib/hover'
import type { HoverContext } from '@/lib/types'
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
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
}

// "show me X over the last month", "go back", "full screen the chart", "compare these" drive the dashboard
const UI_COMMAND = /^(please\s+)?(show( me)?|go back|back|undo|full ?screen|exit full ?screen|zoom|compare|filter|open|close)\b/i

// alert responses and approvals: "run the weekend promo", "match it", "hold", "approve", "cancel"
const RESPOND = /^(please\s+)?(run|match|hold|go with|do the|let'?s do)\b/i
const APPROVE = /^(approve|approved|yes,? do it|do it|confirm)\b/i
const DENY = /^(cancel|deny|not now|no,? don'?t)\b/i
const fail = (what: string) => (e: Error) => toast(`Couldn’t ${what}: ${e.message}`, 'error')

function ask(q: string, target: HoverContext | null) {
  const t = q.trim()
  if (APPROVE.test(t)) { set({ askTarget: null }); api.approve().catch(fail('approve')); return }
  if (DENY.test(t)) { set({ askTarget: null }); api.deny().catch(fail('cancel')); return }
  if (RESPOND.test(t)) { set({ askTarget: null }); api.select({ option_text: t }).catch(fail('pick that option')); return }
  if (UI_COMMAND.test(t)) {
    set({ askTarget: null })
    api.ui(t).catch(() => toast('Couldn’t change the view. Is the backend running?', 'error'))
    return
  }
  startAsk(q, target)
  api.ask(q, target).catch(() => {
    set({ askPending: null, askTarget: null })
    toast('Couldn’t get an answer right now.', 'error')
  })
}

export function PushToAsk() {
  const [on, setOn] = useState(false)
  const [heard, setHeard] = useState('')
  const [targetLabel, setTargetLabel] = useState<string | null>(null)
  const rec = useRef<Rec | null>(null)
  const text = useRef('')
  const lockedTarget = useRef<HoverContext | null>(null)

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || typing(e.target) || rec.current) return
      e.preventDefault()

      // Capture the exact element under the mouse pointer right this instant.
      const captured = capturePointerHover()
      lockedTarget.current = captured
      setTargetLabel(captured?.label ?? null)
      set({ askTarget: captured })

      if (!Ctor) {
        set({ askTarget: null })
        toast('Hold-to-ask needs Chrome or Edge.', 'error')
        return
      }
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
      r.onerror = (ev) => {
        if (ev.error !== 'no-speech' && ev.error !== 'aborted') toast(`Microphone: ${ev.error}`, 'error')
      }
      r.onend = () => {
        const finalTarget = lockedTarget.current
        const q = text.current
        rec.current = null
        lockedTarget.current = null
        setOn(false)
        setHeard('')
        setTargetLabel(null)
        if (q) ask(q, finalTarget)
        else set({ askTarget: null })
      }
      rec.current = r
      setOn(true)
      try {
        r.start()
      } catch {
        rec.current = null
        lockedTarget.current = null
        setOn(false)
        setTargetLabel(null)
        set({ askTarget: null })
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !rec.current) return
      e.preventDefault()
      rec.current.stop()
    }
    const onBlur = () => {
      if (rec.current) {
        try { rec.current.stop() } catch { /* ignore */ }
      }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  if (!on) return null
  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 flex-col items-center gap-1 rounded-2xl bg-[#152A32] px-5 py-2.5 text-white shadow-[var(--shadow-pop)]">
      <div className="flex items-center gap-2 text-[0.9rem]">
        <span className="h-2 w-2 shrink-0 animate-pulse-dot rounded-full bg-[#E43D3A]" />
        <span className="font-semibold">Listening</span>
        <span className="max-w-[52ch] truncate opacity-85">
          {heard || 'Ask about this, then let go of Space'}
        </span>
      </div>
      {targetLabel && (
        <span className="max-w-[60ch] truncate text-[0.76rem] text-[#C8E9DA]">
          Pointing at: {targetLabel}
        </span>
      )}
    </div>
  )
}
