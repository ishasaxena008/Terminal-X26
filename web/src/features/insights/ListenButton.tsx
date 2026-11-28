import { Mic, MicOff } from 'lucide-react'
import { toggleDictation, useDictation } from '@/lib/dictation'
import { cx } from '@/lib/ui'

/** Top-bar shortcut for dictation: what you say is typed into the main box (press Enter to send). */
export function ListenButton() {
  const on = useDictation((s) => s.on)
  const start = () => {
    if (!on) document.getElementById('sg-query')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    toggleDictation()
  }
  return (
    <button
      onClick={start}
      aria-pressed={on}
      title={on ? 'Stop listening' : 'Speak instead of typing: your words go into the box on the right'}
      className={cx(
        'flex h-9 cursor-pointer items-center gap-2 rounded-lg px-3 text-sm transition-colors duration-150',
        on ? 'bg-danger-soft text-danger' : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
      )}
    >
      {on
        ? <span aria-hidden className="h-2 w-2 shrink-0 animate-pulse-dot rounded-full bg-danger" />
        : <Mic size={16} strokeWidth={1.75} aria-hidden />}
      {on ? 'Listening' : 'Listen'}
      {on && <MicOff size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />}
    </button>
  )
}
