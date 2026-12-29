import { ArrowUp, LoaderCircle, Mic, Square } from 'lucide-react'
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { canDictate, stopDictation, toggleDictation, useDictation } from '@/lib/dictation'
import { cx } from '@/lib/ui'
import { get, saveQueries, set, toast, useStore } from '@/state/store'
import { applyUiAction } from '@/state/view'

// "show me Daily Grind", "go back", "compare these", "zoom to last week" drive the dashboard instead.
const UI_COMMAND = /^\s*(show( me)?|go back|back|undo|compare|zoom|filter|focus on|open|close|full ?screen|reset (the )?view)\b/i

let nextId = Date.now()

export async function submitQuery(text: string) {
  const q = text.trim()
  if (!q) return
  if (get().mode === 'live' && !get().backendOnline) {
    toast('The backend isn’t running, so there’s nothing to ask yet.', 'error')
    return
  }
  if (UI_COMMAND.test(q)) {
    try {
      const action = await api.ui(q)
      applyUiAction(action)
    } catch (e) {
      toast(`Couldn't do that: ${(e as Error).message}`, 'error')
    }
    return
  }
  const id = nextId++
  set((s) => ({ queries: [{ id, text: q, status: 'pending' as const, at: new Date().toISOString() }, ...s.queries] }))
  try {
    const result = await api.query(q)
    set((s) => ({ queries: s.queries.map((x) => (x.id === id ? { ...x, status: 'done' as const, result } : x)) }))
  } catch (e) {
    set((s) => ({ queries: s.queries.map((x) => (x.id === id ? { ...x, status: 'failed' as const } : x)) }))
    toast(`That didn't work: ${(e as Error).message}`, 'error')
  } finally {
    saveQueries(get().queries)
  }
}

function suggestions(hasPrices: boolean, hasCompetitors: boolean): string[] {
  if (!hasPrices) return ['Our latte is $4.75, cappuccino $4.50, drip coffee $2.75']
  if (!hasCompetitors) return ['Add Pilot Coffee', 'Research cafés near me']
  return ['Who is undercutting me?', 'Add Pilot Coffee', 'Should I raise my latte price?']
}

export function Composer() {
  const [text, setText] = useState('')
  const pending = useStore((s) => s.queries.some((q) => q.status === 'pending'))
  const hasPrices = useStore((s) => s.our_menu.length > 0)
  const hasCompetitors = useStore((s) => s.competitors.length > 0)
  const ref = useRef<HTMLTextAreaElement>(null)
  const dictating = useDictation((s) => s.on)
  const heard = useDictation((s) => s.heard)
  const session = useDictation((s) => s.session)
  const base = useRef('')

  // speech goes into the box: whatever was typed before, then the words heard so far
  useEffect(() => { base.current = text.trim() }, [session]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!session) return
    setText(base.current && heard ? `${base.current} ${heard}` : base.current || heard)
  }, [heard, session])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (dictating) { el.scrollTop = el.scrollHeight; return }
    if (session) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) }
  }, [dictating, heard, session])

  // "/" focuses the box from anywhere
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.key === '/' && !['INPUT', 'TEXTAREA'].includes(t.tagName) && !t.isContentEditable) { e.preventDefault(); ref.current?.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // grow with the text, up to 5 lines
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`
  }, [text])

  const send = (e?: FormEvent) => {
    e?.preventDefault()
    if (!text.trim() || pending) return
    if (dictating) stopDictation()
    const q = text
    setText('')
    void submitQuery(q)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
  }
  const use = (s: string) => {
    if (s.endsWith('https://')) { setText(s); ref.current?.focus(); return }
    void submitQuery(s)
  }

  const placeholder = !hasPrices
    ? 'Type your prices, e.g. “our latte is $4.75”'
    : !hasCompetitors
      ? 'Add a shop name or paste their website link'
      : 'Ask anything, update prices, or add a business'

  return (
    <div className="border-b border-line p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2 px-0.5">
        <span className="text-[0.82rem] font-semibold text-ink">Assistant</span>
        <span className="text-[0.74rem] text-ink-3">Type or use the mic below</span>
      </div>
      <form
        onSubmit={send}
        className="flex items-end gap-2 rounded-xl border border-line-2 bg-panel py-1.5 pl-3.5 pr-1.5 transition-[border-color,box-shadow] duration-150 focus-within:border-accent focus-within:shadow-[0_0_0_3px_rgb(31_78_121/0.12)]"
      >
        <label htmlFor="sg-query" className="sr-only">Ask Watchdog</label>
        <textarea
          id="sg-query"
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={dictating ? 'Listening… speak now' : placeholder}
          className="max-h-[132px] min-h-9 flex-1 resize-none bg-transparent py-1.5 text-[0.95rem] leading-6 text-ink outline-none placeholder:text-ink-3"
        />
        {canDictate && (
          <button
            type="button"
            onClick={toggleDictation}
            aria-pressed={dictating}
            aria-label={dictating ? 'Stop dictating' : 'Speak instead of typing'}
            title={dictating ? 'Stop dictating' : 'Speak instead of typing'}
            className={cx(
              'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150',
              dictating ? 'bg-danger-soft text-danger' : 'text-ink-2 hover:bg-ink/5 hover:text-ink',
            )}
          >
            {dictating
              ? <Square size={13} strokeWidth={2.5} fill="currentColor" aria-hidden className="animate-pulse-dot" />
              : <Mic size={17} strokeWidth={1.75} aria-hidden />}
          </button>
        )}
        <button
          type="submit"
          disabled={!text.trim() || pending}
          aria-label="Send"
          className={cx(
            'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-ink text-white',
            'transition-[background-color,opacity,scale] duration-150 ease-out hover:bg-ink/85 motion-safe:enabled:active:scale-[0.96]',
            'disabled:cursor-not-allowed disabled:opacity-30',
          )}
        >
          {pending ? <LoaderCircle size={17} strokeWidth={2} className="animate-spin" aria-hidden /> : <ArrowUp size={17} strokeWidth={2} aria-hidden />}
        </button>
      </form>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {suggestions(hasPrices, hasCompetitors).map((s) => (
          <button
            key={s}
            onClick={() => use(s)}
            disabled={pending}
            className="h-7 cursor-pointer rounded-md px-2 text-[0.8rem] text-ink-2 ring-1 ring-line-2 ring-inset transition-colors duration-150 hover:bg-panel hover:text-ink disabled:opacity-50"
          >
            {s.endsWith('https://') ? 'Track a competitor’s website…' : s}
          </button>
        ))}
        <span className="ml-auto hidden text-[0.75rem] text-ink-3 xl:inline">Press <kbd className="font-mono">/</kbd> to type</span>
      </div>
    </div>
  )
}
