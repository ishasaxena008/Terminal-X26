// Speech -> the main text box, using the browser's own speech recognition (Chrome, Edge, Safari).
// One recognizer for the whole app: the mic in the box and "Listen" in the top bar both drive it.
import { create } from 'zustand'
import { api } from '@/lib/api'
import { toast } from '@/state/store'

// The Web Speech API isn't in TypeScript's DOM lib yet.
type Result = ArrayLike<{ transcript: string }> & { isFinal: boolean }
type Recognition = {
  continuous: boolean; interimResults: boolean; lang: string
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null
  start(): void; stop(): void; abort(): void
}
const W = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }
const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition

export const canDictate = !!Ctor

interface DictationState {
  on: boolean
  /** words heard so far this session (final + the part still being recognised) */
  heard: string
  /** bumps each time a session starts, so the box knows to keep what was typed before */
  session: number
}
export const useDictation = create<DictationState>(() => ({ on: false, heard: '', session: 0 }))

let rec: Recognition | null = null
let finalText = ''
let wanted = false

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the address bar, then try again.',
  'service-not-allowed': 'Microphone access is blocked. Allow it in the address bar, then try again.',
  'audio-capture': 'No microphone found.',
  network: 'Speech recognition needs an internet connection.',
}

export function startDictation() {
  if (!Ctor) { toast('This browser can’t turn speech into text. Use Chrome, Edge or Safari.', 'error'); return }
  if (rec) return
  finalText = ''
  wanted = true
  const r = new Ctor()
  r.continuous = true
  r.interimResults = true
  r.lang = navigator.language || 'en-US'
  r.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i]
      const t = res[0].transcript
      if (res.isFinal) {
        finalText = `${finalText} ${t}`.replace(/\s+/g, ' ').trim()
        api.mentions(t.trim(), 'listen').catch(() => {})   // business names said aloud still get researched
      } else {
        interim += t
      }
    }
    useDictation.setState({ heard: `${finalText} ${interim}`.replace(/\s+/g, ' ').trim() })
  }
  r.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return
    toast(ERRORS[e.error] ?? `Speech recognition stopped (${e.error}).`, 'error')
    wanted = false
  }
  // Chrome ends a session after a pause; carry on until the user stops it
  r.onend = () => {
    if (wanted) { try { r.start(); return } catch { /* fall through */ } }
    rec = null
    useDictation.setState({ on: false })
  }
  rec = r
  useDictation.setState((s) => ({ on: true, heard: '', session: s.session + 1 }))
  try { r.start() } catch { rec = null; useDictation.setState({ on: false }) }
}

export function stopDictation() {
  wanted = false
  rec?.stop()
}

export function toggleDictation() {
  if (useDictation.getState().on) stopDictation()
  else startDictation()
}
