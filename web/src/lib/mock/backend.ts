// Mock backend: same functions as lib/api.ts, answered locally from fixtures, emitting
// the same WS events. Used until Person 1's backend answers /api/health.
import type {
  ActionOut, AnswerOut, Competitor, HistorySeries, LiveEvent, ResearchCard, StateOut, UiAction,
} from '@/lib/types'
import { get as storeGet } from '@/state/store'
import { buildGrid, COMP_PRICES, mainScenarioEvents, PRODUCTS } from './data'
import { fixtureAsk, fixtureBriefing, fixtureEvents, fixtureResearch, fixtureState } from './fixtures'

type Emit = (e: LiveEvent) => void
let emit: Emit = () => {}
export function setMockEmitter(fn: Emit) { emit = fn }

let state: StateOut = fixtureState()
let scenarioApplied = false
const later = (ms: number, fn: () => void) => setTimeout(fn, ms)
const clone = <T,>(x: T): T => structuredClone(x)

function emitSeq(events: LiveEvent[], gap = 350) {
  events.forEach((e, i) => later(i * gap, () => { track(e); emit(e) }))
}

/** keep the mock's own state in sync with what it emits */
function track(e: LiveEvent) {
  switch (e.type) {
    case 'prices_updated': state.grid = e.payload; break
    case 'insight': state.insights = [e.payload, ...state.insights.filter((i) => i.id !== e.payload.id)]; break
    case 'threat_updated': state.threats = state.threats.map((t) => (t.slug === e.payload.slug ? e.payload : t)); break
    case 'research_ready': state.research = [e.payload, ...state.research.filter((r) => r.id !== e.payload.id)]; break
    case 'listening': state.listening = e.payload.on; break
  }
}

function allActions(): ActionOut[] { return state.insights.flatMap((i) => i.actions) }
function saveAction(a: ActionOut) {
  state.insights = state.insights.map((i) => (i.id === a.insight_id ? { ...i, actions: i.actions.map((x) => (x.id === a.id ? a : x)) } : i))
}

function regrid() {
  const overrides: Parameters<typeof buildGrid>[2] = scenarioApplied ? { 'daily-grind|Latte': { price: 3.95, prev_price: 4.75, changed_at: new Date().toISOString() } } : {}
  state.grid = buildGrid(state.our_menu, COMP_PRICES, overrides)
  return state.grid
}

export const mock = {
  async health() { return { ok: true } },
  async state(): Promise<StateOut> { return clone(state) },
  async competitors(): Promise<Competitor[]> { return clone(state.competitors) },
  async addCompetitor(body: { name: string; url?: string; phone?: string }): Promise<Competitor> {
    const c: Competitor = { id: Date.now(), name: body.name, slug: body.name.toLowerCase().replace(/\W+/g, '-'), kind: body.url ? 'web' : 'phone', url: body.url ?? null, phone: body.phone ?? null, distance_m: null, last_checked_at: null, status: 'ok' }
    state.competitors.push(c)
    return c
  },

  async scan(slug: string) {
    if (slug === 'daily-grind' && !scenarioApplied) {
      scenarioApplied = true
      const shared = fixtureEvents().filter((e) => ['scan_started', 'change_detected', 'prices_updated', 'scan_finished', 'insight', 'threat_updated', 'action_suggested'].includes(e.type))
      emitSeq(shared.length ? shared : mainScenarioEvents(state.our_menu))
    } else {
      emitSeq([{ type: 'scan_started', payload: { slug } }, { type: 'scan_finished', payload: { slug, changes: 0, ms: 180 } }])
    }
    return { changes: [] }
  },

  async history(q: { competitor?: string; product?: string; days?: number }): Promise<HistorySeries[]> {
    const days = q.days ?? 30
    const products = q.product ? [q.product] : PRODUCTS
    const comps = state.competitors.filter((c) => !q.competitor || c.slug === q.competitor)
    return comps.flatMap((c) => products.flatMap((product) => {
      const base = COMP_PRICES[c.slug]?.[PRODUCTS.indexOf(product)]
      if (base == null) return []
      const points = Array.from({ length: days + 1 }, (_, i) => {
        const d = days - i
        let price = base
        if (c.slug === 'bean-there' && product === 'Cappuccino' && d > 14) price = 4.15
        if (c.slug === 'daily-grind' && product === 'Latte' && scenarioApplied && d === 0) price = 3.95
        return { at: new Date(Date.now() - d * 86400_000).toISOString(), price }
      })
      return [{ competitor: c.slug, product, points }]
    }))
  },

  async select(body: { action_id?: number; option_text?: string }): Promise<ActionOut> {
    const latest = state.insights.find((i) => i.actions.some((a) => a.status === 'suggested'))
    const pool = latest?.actions ?? []
    const t = (body.option_text ?? '').toLowerCase()
    const a = body.action_id != null
      ? allActions().find((x) => x.id === body.action_id)
      : pool.find((x) => (/promo|weekend|deal/.test(t) && x.kind === 'promo') || (/match/.test(t) && x.kind === 'match') || (/hold|wait|nothing/.test(t) && x.kind === 'hold')) ?? pool[0]
    if (!a) throw new Error('No action to select')
    const ins = state.insights.find((i) => i.id === a.insight_id)!
    const product = ins.change.product ?? 'Latte'
    const newPrice = a.kind === 'match' ? Number(ins.change.after) : a.kind === 'promo' ? 3.75 : undefined
    const updated: ActionOut = {
      ...a, status: 'awaiting_approval',
      draft: a.kind === 'hold' ? { product } : {
        product, new_price: newPrice,
        promo_post: a.kind === 'promo' ? `☕ Weekend special at Priya's Café: ${product.toLowerCase()}s $${newPrice?.toFixed(2)}, Saturday and Sunday only.` : undefined,
        email: `Hi friends, ${product.toLowerCase()}s are now $${newPrice?.toFixed(2)}${a.kind === 'promo' ? ' this weekend' : ''}. See you soon! — Priya`,
      },
    }
    saveAction(updated)
    later(150, () => emit({ type: 'awaiting_approval', payload: updated }))
    return updated
  },

  async approve(body: { action_id?: number } = {}): Promise<ActionOut> {
    const a = allActions().find((x) => (body.action_id != null ? x.id === body.action_id : x.status === 'awaiting_approval'))
    if (!a) throw new Error('Nothing is awaiting approval')
    const done: ActionOut = { ...a, status: 'approved' }
    saveAction(done)
    if (a.draft?.new_price != null && a.draft.product) {
      state.our_menu = state.our_menu.map((m) => (m.product === a.draft!.product ? { ...m, price: a.draft!.new_price! } : m))
    }
    const grid = regrid()
    emitSeq([{ type: 'approved', payload: done }, { type: 'prices_updated', payload: grid }], 200)
    return done
  },

  async deny(body: { action_id?: number } = {}): Promise<ActionOut> {
    const a = allActions().find((x) => (body.action_id != null ? x.id === body.action_id : x.status === 'awaiting_approval'))
    if (!a) throw new Error('Nothing is awaiting approval')
    const done: ActionOut = { ...a, status: 'dismissed' }
    saveAction(done)
    return done
  },

  async context() { return { ok: true } },

  async ask(body: { question: string }): Promise<AnswerOut> {
    const { hover } = storeGet()
    const fx = fixtureAsk()
    let ans: AnswerOut
    if (hover?.competitor === 'daily-grind' && hover.product === 'Latte' && scenarioApplied) {
      ans = {
        answer: 'Daily Grind cut its latte from $4.75 to $3.95 (−17%) today, 3 days after Corner Bean opened 200m from them.',
        sources: [{ type: 'change', id: 101, label: 'Latte −17% · today' }, { type: 'signal', id: 1, label: 'Corner Bean opening · 3d ago' }],
        anchor: hover.element_id,
      }
    } else if (fx && !hover) {
      ans = fx
    } else if (/stock|invest|share price/i.test(body.question)) {
      ans = { answer: "I don't give investment advice.", sources: [], anchor: hover?.element_id ?? null }
    } else if (hover) {
      ans = { answer: `${hover.label}. That's all the tracked data I have on it.`, sources: [{ type: 'price', id: hover.element_id, label: hover.label }], anchor: hover.element_id }
    } else {
      ans = { answer: "I don't have data on that.", sources: [], anchor: null }
    }
    later(900, () => emit({ type: 'answer', payload: ans }))
    return ans
  },

  async ui(body: { command: string }): Promise<UiAction> {
    const c = body.command.trim()
    let a: UiAction
    let m: RegExpMatchArray | null
    if (/^(go )?back\b/i.test(c)) a = { action: 'back', params: {}, toast: 'Back' }
    else if (/compare (these|them)/i.test(c)) a = { action: 'compare', params: {}, toast: 'Comparing hovered items' }
    else if (/full ?screen/i.test(c)) a = { action: 'fullscreen', params: { target: /grid|table/i.test(c) ? 'grid' : 'timeline' }, toast: 'Full screen' }
    else if ((m = c.match(/show (?:me )?(.+?)(?: over| for)? (?:the )?(?:last|past) (week|month|\d+ days)/i))) {
      const days = m[2] === 'week' ? 7 : m[2] === 'month' ? 30 : parseInt(m[2])
      a = { action: 'filter', params: { competitor: m[1], days }, toast: `Showing ${m[1]} · last ${days} days` }
    } else if ((m = c.match(/show (?:me )?(.+)/i))) a = { action: 'filter', params: { competitor: m[1] }, toast: `Showing ${m[1]}` }
    else a = { action: 'highlight', params: {}, toast: `Didn't understand "${c}"` }
    later(100, () => emit({ type: 'ui_action', payload: a }))
    return a
  },

  async mentions(body: { text: string; source: string }) {
    const found = new Set<string>()
    for (const m of body.text.matchAll(/(?:called|named|check out|look into)\s+((?:[A-Z][\w'’]+\s?){1,3})/g)) found.add(m[1].trim())
    for (const m of body.text.matchAll(/((?:[A-Z][\w'’]+\s){1,3})(?:Café|Cafe|Coffee|Bakery)/g)) found.add(m[0].trim())
    const entities = [...found].filter((e) => !state.competitors.some((c) => c.name.toLowerCase() === e.toLowerCase()))
    entities.forEach((entity, i) => {
      later(50, () => emit({ type: 'mention_detected', payload: { entity, source: body.source } }))
      const card: ResearchCard = /pilot/i.test(entity)
        ? { ...fixtureResearch(), id: 200 + i, created_at: new Date().toISOString() }
        : { id: 300 + i, mention_id: 300 + i, name: entity, status: 'not_found', summary: `I couldn't find anything reliable about ${entity}.`, distance_m: null, prices: [], news: [], threat_estimate: null, created_at: new Date().toISOString() }
      later(2500, () => { track({ type: 'research_ready', payload: card }); emit({ type: 'research_ready', payload: card }) })
    })
    return { entities }
  },

  async research(): Promise<ResearchCard[]> { return clone(state.research) },
  async listen(body: { on: boolean }) { const e: LiveEvent = { type: 'listening', payload: { on: body.on } }; track(e); emit(e); return { on: body.on } },

  async briefing() {
    const fx = fixtureBriefing()
    const sentences = fx?.sentences ?? [
      scenarioApplied ? 'Overnight, Daily Grind cut its latte to $3.95, 17% below yours, and added a 50-cent oat-milk fee.' : 'It was a quiet night: no competitor prices changed.',
      scenarioApplied ? 'Their threat score jumped from 48 to 74.' : 'Daily Grind is still your biggest threat at 48.',
      "A new café, Corner Bean, opened on Gould Street three days ago.",
      'Starbucks remains about 12% more expensive than you.',
    ]
    const text = fx?.text ?? sentences.join(' ')
    later(100, () => emit({ type: 'speak', payload: { text } }))
    return { text, sentences }
  },

  async reset() {
    state = fixtureState()
    scenarioApplied = false
    return { ok: true }
  },
}
