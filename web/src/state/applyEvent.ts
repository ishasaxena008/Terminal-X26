import { speak } from '@/lib/speech'
import type { ActionOut, InsightOut, LiveEvent } from '@/lib/types'
import { cellKey, get, set, toast } from './store'
import { applyUiAction, highlightCell } from './view'

let answerId = 1

/** set by lib/ws.ts so a `state_reset` event refetches GET /api/state */
let onStateReset: () => void = () => {}
export function setStateResetHandler(fn: () => void) { onStateReset = fn }
const FLASH_MS = 4500

function patchAction(a: ActionOut) {
  set((s) => ({
    insights: s.insights.map((i) =>
      i.id !== a.insight_id ? i : { ...i, actions: i.actions.map((x) => (x.id === a.id ? a : x)) },
    ),
  }))
}

function upsertInsight(ins: InsightOut) {
  set((s) => ({
    insights: [ins, ...s.insights.filter((i) => i.id !== ins.id)],
    pendingChanges: s.pendingChanges.filter((c) => c.id !== ins.change?.id),
  }))
}

/** Single entry point for every WS event (live or mock). */
export function applyEvent(evt: LiveEvent) {
  switch (evt.type) {
    case 'scan_started':
      set((s) => ({ scanning: { ...s.scanning, [evt.payload.slug]: true } }))
      break
    case 'scan_finished':
      set((s) => ({ scanning: { ...s.scanning, [evt.payload.slug]: false }, last_scan_at: new Date().toISOString() }))
      break
    case 'change_detected': {
      const c = evt.payload
      set((s) => ({
        pendingChanges: s.insights.some((i) => i.change?.id === c.id)
          ? s.pendingChanges
          : [c, ...s.pendingChanges.filter((x) => x.id !== c.id)],
      }))
      if (c.product) {
        const key = cellKey(c.competitor_slug, c.product)
        set((s) => ({ flashing: { ...s.flashing, [key]: Date.now() + FLASH_MS } }))
        setTimeout(() => set((s) => {
          const f = { ...s.flashing }
          if ((f[key] ?? 0) <= Date.now()) delete f[key]
          return { flashing: f }
        }), FLASH_MS + 50)
      }
      break
    }
    case 'prices_updated':
      set({ grid: evt.payload })
      break
    case 'signal':
      set((s) => ({ signals: [evt.payload, ...s.signals.filter((x) => x.id !== evt.payload.id)] }))
      break
    case 'threat_updated':
      set((s) => {
        const exists = s.threats.some((t) => t.slug === evt.payload.slug)
        return {
          threats: exists ? s.threats.map((t) => (t.slug === evt.payload.slug ? evt.payload : t)) : [...s.threats, evt.payload],
        }
      })
      break
    case 'insight':
      upsertInsight(evt.payload)
      break
    case 'action_suggested':
      for (const a of evt.payload) {
        const ins = get().insights.find((i) => i.id === a.insight_id)
        if (ins && !ins.actions.some((x) => x.id === a.id)) {
          set((s) => ({ insights: s.insights.map((i) => (i.id === a.insight_id ? { ...i, actions: [...i.actions, a] } : i)) }))
        } else patchAction(a)
      }
      break
    case 'awaiting_approval':
      patchAction(evt.payload)
      break
    case 'approved':
      patchAction(evt.payload)
      set({ justApproved: evt.payload.id })
      toast(`Approved: ${evt.payload.label}`, 'success')
      setTimeout(() => { if (get().justApproved === evt.payload.id) set({ justApproved: null }) }, 6000)
      break
    case 'mention_detected':
      set((s) => ({
        mentions: s.mentions.some((m) => m.entity.toLowerCase() === evt.payload.entity.toLowerCase())
          ? s.mentions
          : [{ ...evt.payload, at: new Date().toISOString() }, ...s.mentions],
      }))
      break
    case 'research_ready':
      set((s) => ({ research: [evt.payload, ...s.research.filter((r) => r.id !== evt.payload.id)] }))
      break
    case 'answer': {
      // typed questions show in the insight feed; don't also pop a bubble for them
      if (get().queries.some((q) => q.status === 'pending') && !get().askPending) break
      const pending = get().askPending
      const rings = pending?.rings?.length ? pending.rings : evt.payload.anchor ? [evt.payload.anchor] : []
      set({ askPending: null, answer: { ...evt.payload, id: answerId++, question: pending?.question, rings } })
      break
    }
    case 'ui_action':
      applyUiAction(evt.payload)
      break
    case 'setup_progress':
      set({ setup: evt.payload })
      break
    case 'listening':
      set({ listening: evt.payload.on })
      break
    case 'voice_command': {
      const { tool, text } = evt.payload
      toast(text ? `Voice: “${text}”` : `Voice: ${tool}`, 'voice', 4500)
      if (tool === 'ask') startAsk(text)
      break
    }
    case 'speak':
      speak(evt.payload.text)
      break
    case 'toast':
      if (evt.payload?.text) toast(evt.payload.text, 'info')
      break
    case 'state_reset':
      set({ answer: null, askPending: null, justApproved: null, flashing: {}, highlight: null })
      onStateReset()
      break
    case 'error':
      toast(friendlyError(evt.payload.where, evt.payload.message), 'error', 6000)
      break
    default:
      break
  }
}

/** Marks the exact hovered/locked element(s) with a focus ring while an ask is pending. */
export function startAsk(question?: string, lockedTarget?: import('@/lib/types').HoverContext | null) {
  const { hover, prevHover } = get()
  const active = lockedTarget !== undefined ? lockedTarget : hover
  const compare = /\b(compare|these|both)\b/i.test(question ?? '')
  const rings = [active?.element_id, compare ? prevHover?.element_id : undefined].filter(Boolean) as string[]
  set({ askTarget: null, askPending: { question, rings, since: Date.now() }, answer: null })
  setTimeout(() => {
    const p = get().askPending
    if (p && Date.now() - p.since >= 12000) set({ askPending: null })
  }, 12100)
}

export { highlightCell }

/** Backend `error` events are for engineers ("scan:daily-grind: ..."); say it in plain words. */
function friendlyError(where: string, message: string) {
  const slug = where.startsWith('scan:') ? where.slice(5) : null
  if (slug) {
    const name = get().competitors.find((c) => c.slug === slug)?.name ?? slug
    if (/no menu items/i.test(message)) return `Couldn't find prices on ${name}'s page.`
    if (/timed out/i.test(message)) return `${name}'s website took too long to load.`
    return `Couldn't check ${name}: ${message}`
  }
  return message
}
