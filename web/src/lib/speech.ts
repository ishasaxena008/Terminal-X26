import { get, set } from '@/state/store'

// Queued browser SpeechSynthesis so `speak` events never overlap.
const queue: string[] = []
let speaking = false

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = speechSynthesis.getVoices()
  return (
    voices.find((v) => /Samantha|Google US English|Ava|Allison/i.test(v.name)) ||
    voices.find((v) => v.lang?.startsWith('en'))
  )
}

function next() {
  if (speaking || !queue.length || !('speechSynthesis' in window)) return
  const text = queue.shift()!
  const u = new SpeechSynthesisUtterance(text)
  const v = pickVoice()
  if (v) u.voice = v
  u.rate = 1.03
  speaking = true
  const done = () => { speaking = false; next() }
  u.onend = done
  u.onerror = done
  speechSynthesis.speak(u)
}

export function speak(text: string) {
  if (!text || get().muted) return
  queue.push(text)
  next()
}

export function setMuted(muted: boolean) {
  set({ muted })
  localStorage.setItem('sg-muted', muted ? '1' : '0')
  if (muted && 'speechSynthesis' in window) {
    queue.length = 0
    speechSynthesis.cancel()
    speaking = false
  }
}
