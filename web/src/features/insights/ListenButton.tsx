import { Mic, MicOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { cx } from '@/lib/ui'
import { toast, useStore } from '@/state/store'

// The Web Speech API isn't in TypeScript's DOM lib yet.
type Recognition = {
  continuous: boolean; interimResults: boolean; lang: string
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null
  start(): void; stop(): void
}
const SR = (window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition })
const Ctor = SR.SpeechRecognition ?? SR.webkitSpeechRecognition

/**
 * Opt-in listening. While on (and only then) the browser transcribes speech and sends each finished
 * sentence to POST /api/mentions; the backend keeps business names it finds, never the transcript.
 */
export function ListenButton() {
  const listening = useStore((s) => s.listening)
  const [caption, setCaption] = useState('')
  const rec = useRef<Recognition | null>(null)
  const want = useRef(false)

  useEffect(() => {
    want.current = listening
    if (!listening) { rec.current?.stop(); rec.current = null; setCaption(''); return }
    if (!Ctor) { toast('This browser can’t transcribe speech. Use Chrome or Edge.', 'error'); return }
    const r = new Ctor()
    r.continuous = true
    r.interimResults = true
    r.lang = 'en-US'
    r.onresult = (e) => {
      const res = e.results[e.results.length - 1]
      const text = res[0].transcript.trim()
      setCaption(text.split(/\s+/).slice(-7).join(' '))
      if (res.isFinal && text) api.mentions(text, 'listen').catch(() => {})
    }
    r.onerror = (e) => { if (e.error === 'not-allowed') { toast('Microphone access was blocked.', 'error'); api.listen(false).catch(() => {}) } }
    r.onend = () => { if (want.current) { try { r.start() } catch { /* already restarting */ } } }
    rec.current = r
    try { r.start() } catch { /* already started */ }
    return () => { r.onend = null; r.stop() }
  }, [listening])

  const toggle = () => api.listen(!listening)
    .then((r) => useStore.setState({ listening: r.on }))
    .catch((e) => toast(`Couldn't change listening: ${e.message}`, 'error'))

  return (
    <button
      onClick={toggle}
      aria-pressed={listening}
      title={listening ? 'Stop listening' : 'Listen for business names you mention and research them'}
      className={cx(
        'flex h-9 max-w-[22rem] cursor-pointer items-center gap-2 rounded-lg px-3 text-sm transition-colors duration-150',
        listening ? 'bg-danger-soft text-danger' : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
      )}
    >
      {listening
        ? <span aria-hidden className="h-2 w-2 shrink-0 animate-pulse-dot rounded-full bg-danger" />
        : <Mic size={16} strokeWidth={1.75} aria-hidden />}
      <span className="truncate">{listening ? (caption ? `Listening · ${caption}` : 'Listening') : 'Listen'}</span>
      {listening && <MicOff size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />}
    </button>
  )
}
