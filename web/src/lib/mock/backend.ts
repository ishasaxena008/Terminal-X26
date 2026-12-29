// Mock / standalone backend: answers every api.ts call locally from fixtures + live browser state,
// emitting the same WS events. Also powers real OpenStreetMap discovery (Nominatim / Photon / Overpass)
// and a real-time conversational analyst over whatever businesses and prices are currently tracked.
import type {
  ActionOut, AnswerOut, Business, Competitor, EmailAccountOut, GridCell, HistorySeries, LiveEvent,
  PriceGrid, QueryOut, ResearchCard, SetupState, SetupStep, StateOut, ThreatBreakdown, ThreatOut, UiAction,
} from '@/lib/types'
import { get as storeGet } from '@/state/store'
import { COMP_PRICES, mainScenarioEvents, PRODUCTS } from './data'
import { fixtureAsk, fixtureBriefing, fixtureEvents, fixtureResearch, fixtureState } from './fixtures'

type Emit = (e: LiveEvent) => void
let emit: Emit = () => {}
export function setMockEmitter(fn: Emit) { emit = fn }

const DEFAULT_BUSINESS: Business = {
  name: "Priya's Café",
  website: null,
  address: 'Toronto, ON',
  lat: 43.6577,
  lng: -79.3788,
  category: 'cafe',
  radius_m: 1200,
}

let state: StateOut = initState()
let scenarioApplied = false
let compPrices: Record<string, Record<string, number>> = seedPriceMap(state)
let historyOverrides: Record<string, { at: string; price: number }[]> = {}
let setupAbort: AbortController | null = null

const later = (ms: number, fn: () => void) => setTimeout(fn, ms)
const clone = <T,>(x: T): T => structuredClone(x)

function initState(): StateOut {
  const s = fixtureState()
  if (!s.business) s.business = { ...DEFAULT_BUSINESS }
  if (!s.setup) s.setup = { running: false, steps: [], error: null }
  if (!s.contacts) s.contacts = []

  // Seed realistic recent menu changes for the top competitor (Daily Grind) so
  // "Their menu: what changed" immediately demonstrates price diffs.
  const oneDayAgo = new Date(Date.now() - 86_400_000).toISOString()
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString()
  for (const cell of s.grid.cells) {
    if (cell.slug === 'daily-grind' && cell.product === 'Latte' && cell.price != null) {
      cell.prev_price = +(cell.price + 0.25).toFixed(2)
      cell.changed_at = oneDayAgo
    }
    if (cell.slug === 'daily-grind' && cell.product === 'Cold Brew' && cell.price != null) {
      cell.prev_price = +(cell.price + 0.40).toFixed(2)
      cell.changed_at = twoDaysAgo
    }
  }
  return s
}

function seedPriceMap(s: StateOut): Record<string, Record<string, number>> {
  const map: Record<string, Record<string, number>> = {}
  for (const c of s.grid.cells) {
    if (c.price == null || c.slug === 'us') continue
    if (!map[c.slug]) map[c.slug] = {}
    map[c.slug][c.product] = c.price
  }
  return map
}

function emitSeq(events: LiveEvent[], gap = 280) {
  events.forEach((e, i) => later(i * gap, () => { track(e); emit(e) }))
}

/** keep the mock's own state in sync with what it emits */
function track(e: LiveEvent) {
  switch (e.type) {
    case 'prices_updated': state.grid = e.payload; break
    case 'insight': state.insights = [e.payload, ...state.insights.filter((i) => i.id !== e.payload.id)]; break
    case 'threat_updated':
      state.threats = state.threats.some((t) => t.slug === e.payload.slug)
        ? state.threats.map((t) => (t.slug === e.payload.slug ? e.payload : t))
        : [...state.threats, e.payload]
      break
    case 'research_ready': state.research = [e.payload, ...state.research.filter((r) => r.id !== e.payload.id)]; break
    case 'listening': state.listening = e.payload.on; break
    case 'setup_progress': state.setup = e.payload; break
  }
}

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'business'
  let slug = base
  let n = 2
  while (state.competitors.some((c) => c.slug === slug)) {
    slug = `${base}-${n++}`
  }
  return slug
}

function hashSeed(str: string): number {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function roundNickel(n: number): number {
  return Math.max(0.5, Math.round(n * 20) / 20)
}

function rebuildGrid(): PriceGrid {
  const prevCells = new Map(state.grid.cells.map((c) => [`${c.slug}|${c.product}`, c]))
  const productSet = new Set<string>([
    ...state.grid.products,
    ...state.our_menu.map((m) => m.product),
    ...Object.values(compPrices).flatMap((p) => Object.keys(p)),
  ])
  const products = [...productSet]
  const ourName = state.business?.name || "You"
  const columns = [
    { slug: 'us', name: ourName, is_us: true },
    ...state.competitors.map((c) => ({ slug: c.slug, name: c.name, is_us: false })),
  ]
  const ourByProduct = new Map(state.our_menu.map((m) => [m.product.toLowerCase(), m]))
  const cells: GridCell[] = []

  for (const product of products) {
    const ours = ourByProduct.get(product.toLowerCase())
    const row: GridCell[] = []
    for (const col of columns) {
      const prev = prevCells.get(`${col.slug}|${product}`)
      if (col.is_us) {
        if (!ours) continue
        const size = ours.size_oz ?? prev?.size_oz ?? null
        row.push({
          product,
          slug: 'us',
          price: ours.price,
          size_oz: size,
          price_per_oz: size ? +(ours.price / size).toFixed(2) : null,
          source: 'us',
          delta_pct: 0,
          cheapest: false,
          changed_at: prev && prev.price !== ours.price ? new Date().toISOString() : prev?.changed_at ?? null,
          prev_price: prev && prev.price !== ours.price ? prev.price : prev?.prev_price ?? null,
        })
      } else {
        const price = compPrices[col.slug]?.[product]
        if (price == null) continue
        const comp = state.competitors.find((c) => c.slug === col.slug)
        const size = ours?.size_oz ?? prev?.size_oz ?? null
        const delta = ours && ours.price > 0 ? +(((price - ours.price) / ours.price) * 100).toFixed(2) : null
        row.push({
          product,
          slug: col.slug,
          price,
          size_oz: size,
          price_per_oz: size ? +(price / size).toFixed(2) : null,
          source: prev?.source ?? (comp?.kind === 'phone' ? 'phone' : comp?.url ? 'web' : 'seed'),
          delta_pct: delta,
          cheapest: false,
          changed_at: prev && prev.price !== price ? new Date().toISOString() : prev?.changed_at ?? null,
          prev_price: prev && prev.price !== price ? prev.price : prev?.prev_price ?? null,
        })
      }
    }
    if (row.length > 0) {
      const min = Math.min(...row.map((r) => r.price!))
      row.forEach((r) => { r.cheapest = r.price === min })
      cells.push(...row)
    }
  }

  state.grid = { products, columns, cells }
  return state.grid
}

function computeThreatFor(comp: Competitor): ThreatOut {
  const existing = state.threats.find((t) => t.slug === comp.slug)
  const dist = comp.distance_m
  const distancePts = dist == null ? 8 : dist <= 300 ? 18 : dist <= 500 ? 14 : dist <= 800 ? 10 : dist <= 1500 ? 6 : 3
  const cuts = state.insights.map((i) => i.change).filter((c) => c.competitor_slug === comp.slug && c.kind === 'price_down')
  const dropsPts = Math.min(20, cuts.length * 10)
  const opening = state.signals.find((s) => s.competitor_slug === comp.slug && s.type === 'opening')
  const openingPts = opening ? 10 : 0
  const compCells = state.grid.cells.filter((c) => c.slug === comp.slug && c.delta_pct != null)
  const avgGapPct = compCells.length
    ? Math.round(compCells.reduce((acc, c) => acc + -(c.delta_pct ?? 0), 0) / compCells.length)
    : 0
  const gapPts = Math.max(0, Math.min(40, Math.round((avgGapPct + 8) * 1.4)))
  const rawScore = Math.max(8, Math.min(95, distancePts + dropsPts + openingPts + gapPts))
  const score = compCells.length ? rawScore : (existing?.score ?? Math.max(10, distancePts))
  const prevScore = existing?.score ?? score

  const parts: string[] = []
  if (compCells.length) {
    parts.push(avgGapPct > 1 ? `prices ${avgGapPct}% below you` : avgGapPct < -1 ? `prices ${Math.abs(avgGapPct)}% above you` : 'priced close to you')
  } else {
    parts.push('no prices published yet')
  }
  if (dist != null) parts.push(`${dist}m away`)
  if (cuts.length) parts.push(`cut ${cuts[0].product?.toLowerCase() ?? 'prices'} recently`)
  else if (opening) parts.push('new café opened nearby')

  const spark = existing?.sparkline?.length ? [...existing.sparkline.slice(-6), score] : [Math.max(5, score - 2), score - 1, score - 1, score, score, score, score]
  return {
    slug: comp.slug,
    name: comp.name,
    score,
    prev_score: prevScore,
    reason: `Threat: ${parts.join(', ')}`,
    sparkline: spark,
  }
}

function recomputeAllThreats(): ThreatOut[] {
  state.threats = state.competitors.map(computeThreatFor).sort((a, b) => b.score - a.score)
  return state.threats
}

function generateSamplePricesFor(name: string): Record<string, number> {
  const seed = hashSeed(name)
  const out: Record<string, number> = {}
  const baseFactor = 0.88 + ((seed % 26) / 100) // 0.88 to 1.13 vs our menu
  const list = state.our_menu.length ? state.our_menu : PRODUCTS.map((p, i) => ({ id: i + 1, product: p, price: 4.5, size_oz: null }))
  list.forEach((m, i) => {
    const jitter = (((seed >> (i % 12)) % 9) - 4) * 0.025
    out[m.product] = roundNickel(m.price * (baseFactor + jitter))
  })
  return out
}

function parsePricePairs(text: string): { product: string; price: number }[] {
  const pairs: { product: string; price: number }[] = []
  const seen = new Set<string>()
  const known = [...new Set([...state.our_menu.map((m) => m.product), ...state.grid.products, ...PRODUCTS])]

  // First match known product names followed by price (e.g. "latte is $4.75", "cold brew $5.10")
  for (const prod of known) {
    const escaped = prod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const re = new RegExp(`\\b${escaped}\\b(?:\\s+(?:is|at|to|=|price|costs|for))?\\s*\\$?\\s*(\\d{1,3}(?:\\.\\d{1,2})?)`, 'i')
    const m = text.match(re)
    if (m) {
      const price = parseFloat(m[1])
      if (price > 0 && price < 500 && !seen.has(prod.toLowerCase())) {
        seen.add(prod.toLowerCase())
        pairs.push({ product: prod, price })
      }
    }
  }

  // Fallback generic comma/newline pairs: "Americano $3.50, Tea 2.75"
  if (pairs.length === 0) {
    const re = /([A-Za-z][A-Za-z\s'-]{1,24}?)\s+(?:is\s+|to\s+|at\s+|:\s*)?\$\s*(\d{1,3}(?:\.\d{1,2})?)/g
    for (const m of text.matchAll(re)) {
      const rawName = m[1].replace(/^(our|my|set|change|update|make|price of|a|an|the|and)\s+/i, '').trim()
      const price = parseFloat(m[2])
      if (!rawName || price <= 0 || price >= 500) continue
      const match = known.find((k) => k.toLowerCase() === rawName.toLowerCase())
      const product = match ?? rawName.replace(/\b\w/g, (c) => c.toUpperCase())
      if (!seen.has(product.toLowerCase())) {
        seen.add(product.toLowerCase())
        pairs.push({ product, price })
      }
    }
  }
  return pairs
}

function allActions(): ActionOut[] { return state.insights.flatMap((i) => i.actions) }
function saveAction(a: ActionOut) {
  state.insights = state.insights.map((i) => (i.id === a.insight_id ? { ...i, actions: i.actions.map((x) => (x.id === a.id ? a : x)) } : i))
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)))
}

async function fetchJsonWithTimeout(url: string, opts: RequestInit = {}, timeoutMs = 4500): Promise<unknown> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

export interface AddCompetitorInput {
  name: string
  url?: string
  phone?: string
  distance_m?: number | null
  prices?: { product: string; price: number }[]
  fill_sample?: boolean
}

export const mock = {
  async health() { return { ok: true } },
  async state(): Promise<StateOut> { return clone(state) },
  async competitors(): Promise<Competitor[]> { return clone(state.competitors) },

  async addCompetitor(body: AddCompetitorInput): Promise<Competitor> {
    const name = body.name.trim()
    const slug = slugify(name)
    const dist = body.distance_m != null && Number.isFinite(body.distance_m)
      ? Math.max(20, Math.round(body.distance_m))
      : 200 + (hashSeed(name) % 900)
    const comp: Competitor = {
      id: Date.now(),
      name,
      slug,
      kind: body.url ? 'web' : body.phone ? 'phone' : 'seeded',
      url: body.url?.trim() || null,
      phone: body.phone?.trim() || null,
      distance_m: dist,
      last_checked_at: new Date().toISOString(),
      status: 'ok',
    }
    state.competitors = [...state.competitors, comp]

    const enteredPrices = body.prices?.filter((p) => p.product && p.price > 0) ?? []
    if (enteredPrices.length > 0) {
      compPrices[slug] = {}
      for (const p of enteredPrices) {
        const canonical = state.our_menu.find((m) => m.product.toLowerCase() === p.product.toLowerCase())?.product
          ?? state.grid.products.find((g) => g.toLowerCase() === p.product.toLowerCase())
          ?? p.product.replace(/\b\w/g, (ch) => ch.toUpperCase())
        compPrices[slug][canonical] = p.price
        if (!state.our_menu.some((m) => m.product.toLowerCase() === canonical.toLowerCase())) {
          state.our_menu.push({ id: Date.now() + Math.floor(Math.random() * 1000), product: canonical, price: roundNickel(p.price * 1.02), size_oz: null })
        }
      }
    } else if (body.fill_sample !== false) {
      compPrices[slug] = generateSamplePricesFor(name)
    } else {
      compPrices[slug] = {}
    }

    const grid = rebuildGrid()
    const threat = computeThreatFor(comp)
    state.threats = [...state.threats.filter((t) => t.slug !== slug), threat].sort((a, b) => b.score - a.score)
    state.last_scan_at = new Date().toISOString()

    // Emit live events so table, threat strip, and timeline graph all refresh right away
    emit({ type: 'prices_updated', payload: clone(grid) })
    emit({ type: 'threat_updated', payload: clone(threat) })
    emit({ type: 'state_reset', payload: {} })
    return clone(comp)
  },

  async scan(slug: string) {
    if (slug === 'daily-grind' && !scenarioApplied) {
      scenarioApplied = true
      compPrices['daily-grind'] = { ...(compPrices['daily-grind'] ?? {}), Latte: 3.95 }
      const shared = fixtureEvents().filter((e) => ['scan_started', 'change_detected', 'prices_updated', 'scan_finished', 'insight', 'threat_updated', 'action_suggested'].includes(e.type))
      emitSeq(shared.length ? shared : mainScenarioEvents(state.our_menu))
    } else {
      emitSeq([{ type: 'scan_started', payload: { slug } }, { type: 'scan_finished', payload: { slug, changes: 0, ms: 180 } }])
    }
    return { changes: [] }
  },

  async history(q: { competitor?: string; product?: string; days?: number }): Promise<HistorySeries[]> {
    const days = q.days ?? 30
    const allProducts = q.product ? [q.product] : state.grid.products.length ? state.grid.products : PRODUCTS
    const out: HistorySeries[] = []

    // Include our own baseline series when viewing all competitors
    if (!q.competitor) {
      for (const product of allProducts) {
        const ours = state.our_menu.find((m) => m.product === product)
        if (!ours) continue
        const points = Array.from({ length: days + 1 }, (_, i) => {
          const d = days - i
          return { at: new Date(Date.now() - d * 86400_000).toISOString(), price: ours.price }
        })
        out.push({ competitor: 'us', product, points })
      }
    }

    const comps = state.competitors.filter((c) => !q.competitor || c.slug === q.competitor)
    for (const c of comps) {
      for (const product of allProducts) {
        const livePrice = compPrices[c.slug]?.[product]
        const fallbackIdx = PRODUCTS.indexOf(product)
        const base = livePrice ?? (fallbackIdx >= 0 ? COMP_PRICES[c.slug]?.[fallbackIdx] : undefined)
        if (base == null) continue
        const seed = hashSeed(`${c.slug}|${product}`)
        const changeDay = 6 + (seed % 14)
        const priorPrice = roundNickel(base * (1 + (((seed % 5) - 2) * 0.025)))
        const custom = historyOverrides[`${c.slug}|${product}`]
        if (custom?.length) {
          out.push({ competitor: c.slug, product, points: custom })
          continue
        }
        const points = Array.from({ length: days + 1 }, (_, i) => {
          const d = days - i
          let price = base
          if (c.slug === 'bean-there' && product === 'Cappuccino' && d > 14) price = 4.15
          else if (c.slug === 'daily-grind' && product === 'Latte' && scenarioApplied && d > 0) price = 4.75
          else if (d > changeDay && Math.abs(priorPrice - base) >= 0.05) price = priorPrice
          return { at: new Date(Date.now() - d * 86400_000).toISOString(), price }
        })
        out.push({ competitor: c.slug, product, points })
      }
    }
    return out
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
        promo_post: a.kind === 'promo' ? `☕ Weekend special at ${state.business?.name ?? "our café"}: ${product.toLowerCase()}s $${newPrice?.toFixed(2)}, Saturday and Sunday only.` : undefined,
        email: `Hi friends, ${product.toLowerCase()}s are now $${newPrice?.toFixed(2)}${a.kind === 'promo' ? ' this weekend' : ''}. See you soon!`,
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
    const grid = rebuildGrid()
    recomputeAllThreats()
    emitSeq([{ type: 'approved', payload: done }, { type: 'prices_updated', payload: clone(grid) }], 200)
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

  async ask(body: { question: string; target?: import('@/lib/types').HoverContext | null }): Promise<AnswerOut> {
    const hover = body.target !== undefined ? body.target : storeGet().hover
    const q = body.question.trim()
    const ql = q.toLowerCase()
    const live = storeGet()
    let ans: AnswerOut

    if (/stock|invest|share price/i.test(q)) {
      ans = { answer: "I don't give investment advice.", sources: [], anchor: hover?.element_id ?? null }
    } else if (hover?.kind === 'price_cell' && hover.competitor && hover.product) {
      const product = hover.product
      const slug = hover.competitor
      const isUs = slug === 'us'
      const comp = live.competitors.find((c) => c.slug === slug)
      const compName = isUs ? (live.business?.name || 'You') : (comp?.name ?? slug)
      const cell = live.grid?.cells.find((c) => c.slug === slug && c.product === product)
      const ourCell = live.grid?.cells.find((c) => c.slug === 'us' && c.product === product)
      const peers = (live.grid?.cells ?? []).filter((c) => c.product === product && c.slug !== 'us' && c.price != null)
      const lowest = peers.length ? [...peers].sort((a, b) => (a.price ?? 999) - (b.price ?? 999))[0] : null
      const lowestName = lowest ? (live.competitors.find((c) => c.slug === lowest.slug)?.name ?? lowest.slug) : null

      if (!cell || cell.price == null) {
        ans = {
          answer: `We don't have a listed ${product} price for ${compName} yet. Use the Call or Email buttons right in that cell to ask them directly.`,
          sources: [{ type: 'missing', id: hover.element_id, label: `${compName} · ${product} missing` }],
          anchor: hover.element_id,
        }
      } else if (isUs) {
        const diff = lowest && lowest.price != null ? +(cell.price - lowest.price).toFixed(2) : null
        ans = {
          answer: lowest && diff != null && diff > 0
            ? `Your ${product} is $${cell.price.toFixed(2)}. ${lowestName} is currently the lowest at $${lowest.price!.toFixed(2)} ($${diff.toFixed(2)} less). ${/match|lower|drop|should/i.test(ql) ? 'You could match closer if they are pulling regulars, or hold and add a small perk.' : ''}`
            : `Your ${product} is $${cell.price.toFixed(2)}${lowest ? `, and you're already tied with or below ${lowestName} ($${lowest.price!.toFixed(2)}).` : '.'}`,
          sources: [{ type: 'price', id: hover.element_id, label: `Your ${product} · $${cell.price.toFixed(2)}` }],
          anchor: hover.element_id,
        }
      } else {
        const ourP = ourCell?.price
        const vsUs = ourP != null
          ? cell.price < ourP
            ? `$${(ourP - cell.price).toFixed(2)} below your $${ourP.toFixed(2)} (${Math.round(((cell.price - ourP) / ourP) * 100)}%)`
            : cell.price > ourP
              ? `$${(cell.price - ourP).toFixed(2)} above your $${ourP.toFixed(2)} (+${Math.round(((cell.price - ourP) / ourP) * 100)}%)`
              : `the exact same price as yours ($${ourP.toFixed(2)})`
          : ''
        const changeNote = cell.prev_price != null && cell.prev_price !== cell.price
          ? ` It recently moved from $${cell.prev_price.toFixed(2)} to $${cell.price.toFixed(2)}.`
          : ''
        const advice = /match|should|raise|lower|drop|do|advice|why/i.test(ql)
          ? (ourP != null && cell.price < ourP
              ? ` If ${compName} is nearby and taking traffic, consider a short promo or highlighting quality before cutting your base price.`
              : ` You have room to hold steady on ${product}.`)
          : ''
        const extra = (comp?.slug === 'daily-grind' && product === 'Latte' && scenarioApplied)
          ? ' This drop came 3 days after Corner Bean opened nearby.'
          : ''
        ans = {
          answer: `${compName} charges $${cell.price.toFixed(2)} for a ${product}${vsUs ? ` — ${vsUs}` : ''}.${cell.cheapest ? ' That is the lowest price on the grid.' : ''}${changeNote}${extra}${advice}`,
          sources: [{ type: 'price', id: hover.element_id, label: `${compName} · ${product} $${cell.price.toFixed(2)}` }],
          anchor: hover.element_id,
        }
      }
    } else if (hover?.kind === 'competitor_card' && hover.competitor) {
      const threat = live.threats.find((t) => t.slug === hover.competitor)
      const comp = live.competitors.find((c) => c.slug === hover.competitor)
      const name = threat?.name ?? comp?.name ?? hover.competitor
      const distText = comp?.distance_m != null ? `${Math.round(comp.distance_m)} m away` : 'nearby'
      ans = {
        answer: threat
          ? `${name} (${distText}) has a threat score of ${threat.score}/100${threat.prev_score !== threat.score ? ` (was ${threat.prev_score})` : ''}. Main driver: ${threat.reason}.`
          : `${hover.label}.`,
        sources: [{ type: 'threat', id: hover.element_id, label: `${name} · ${threat?.score ?? '—'}/100` }],
        anchor: hover.element_id,
      }
    } else if (hover) {
      const qRes = await this.query(q)
      ans = {
        answer: `${hover.label}. ${qRes.text}`,
        sources: [{ type: 'context', id: hover.element_id, label: hover.label }],
        anchor: hover.element_id,
      }
    } else if (fixtureAsk() && !q) {
      ans = fixtureAsk()!
    } else {
      const qRes = await this.query(q)
      ans = { answer: qRes.text, sources: qRes.sources.map((s, i) => ({ type: 'data', id: i, label: s.label })), anchor: null }
    }
    later(240, () => emit({ type: 'answer', payload: ans }))
    return ans
  },

  async ui(body: { command: string }): Promise<UiAction> {
    const c = body.command.trim()
    let a: UiAction
    let m: RegExpMatchArray | null
    if (/^(go )?back\b|^reset (the )?view\b|^show all\b/i.test(c)) a = { action: 'back', params: {}, toast: 'Back to all competitors' }
    else if (/compare (these|them)/i.test(c)) a = { action: 'compare', params: {}, toast: 'Comparing hovered items' }
    else if (/full ?screen/i.test(c)) a = { action: 'fullscreen', params: { target: /grid|table/i.test(c) ? 'grid' : 'timeline' }, toast: 'Full screen' }
    else if ((m = c.match(/show (?:me )?(.+?)(?: over| for)? (?:the )?(?:last|past) (week|month|\d+ days)/i))) {
      const days = m[2] === 'week' ? 7 : m[2] === 'month' ? 30 : parseInt(m[2])
      a = { action: 'filter', params: { competitor: m[1].trim(), days }, toast: `Showing ${m[1].trim()} · last ${days} days` }
    } else if ((m = c.match(/show (?:me )?(.+)/i))) {
      const target = m[1].trim()
      a = { action: 'filter', params: { competitor: target }, toast: `Showing ${target}` }
    } else {
      a = { action: 'highlight', params: {}, toast: `Didn't understand "${c}"` }
    }
    later(80, () => emit({ type: 'ui_action', payload: a }))
    return a
  },

  async mentions(body: { text: string; source: string }) {
    const found = new Set<string>()
    for (const m of body.text.matchAll(/(?:called|named|check out|look into|research)\s+((?:[A-Z][\w'’]+\s?){1,3})/gi)) found.add(m[1].trim())
    for (const m of body.text.matchAll(/((?:[A-Z][\w'’]+\s){1,3})(?:Café|Cafe|Coffee|Bakery)/g)) found.add(m[0].trim())
    const entities = [...found].filter(Boolean)
    entities.forEach((entity, i) => {
      later(50, () => emit({ type: 'mention_detected', payload: { entity, source: body.source } }))
      const existing = state.competitors.find((c) => c.name.toLowerCase().includes(entity.toLowerCase()))
      const card: ResearchCard = /pilot/i.test(entity)
        ? { ...fixtureResearch(), id: Date.now() + i, created_at: new Date().toISOString() }
        : existing
          ? {
              id: Date.now() + i,
              mention_id: Date.now() + i,
              name: existing.name,
              status: 'ready',
              summary: `${existing.name} is already tracked${existing.distance_m != null ? ` (${existing.distance_m}m away)` : ''}. Current threat score: ${state.threats.find((t) => t.slug === existing.slug)?.score ?? '—'}/100.`,
              distance_m: existing.distance_m,
              prices: Object.entries(compPrices[existing.slug] ?? {}).slice(0, 4).map(([product, price]) => ({ product, price })),
              news: state.signals.filter((s) => s.competitor_slug === existing.slug).map((s) => ({ headline: s.headline, url: s.url ?? '', source: s.source })),
              threat_estimate: state.threats.find((t) => t.slug === existing.slug)?.score ?? null,
              created_at: new Date().toISOString(),
            }
          : {
              id: Date.now() + i,
              mention_id: Date.now() + i,
              name: entity,
              status: 'ready',
              summary: `Tracked preview note for ${entity}. Connect the Python backend with a Gemini key for live web research and verified links, or add ${entity} using “Add business” in the top bar.`,
              distance_m: null,
              prices: [],
              news: [],
              threat_estimate: null,
              created_at: new Date().toISOString(),
            }
      later(600, () => { track({ type: 'research_ready', payload: card }); emit({ type: 'research_ready', payload: card }) })
    })
    return { entities }
  },

  async research(): Promise<ResearchCard[]> { return clone(state.research) },
  async listen(body: { on: boolean }) { const e: LiveEvent = { type: 'listening', payload: { on: body.on } }; track(e); emit(e); return { on: body.on } },

  async briefing() {
    const fx = fixtureBriefing()
    const top = [...state.threats].sort((a, b) => b.score - a.score)[0]
    const sentences = fx?.sentences ?? [
      scenarioApplied ? 'Overnight, Daily Grind cut its latte to $3.95, 17% below yours, and added a 50-cent oat-milk fee.' : `You are tracking ${state.competitors.length} competitors across ${state.grid.products.length} menu items.`,
      top ? `${top.name} is your biggest threat at ${top.score}/100.` : 'Add a competitor to see threat rankings.',
      "A new café, Corner Bean, opened on Gould Street three days ago.",
      'Use the chat box on the right to update your prices, add a shop, or ask about any item.',
    ]
    const text = fx?.text ?? sentences.join(' ')
    later(100, () => emit({ type: 'speak', payload: { text } }))
    return { text, sentences }
  },

  async threatBreakdown(slug: string): Promise<ThreatBreakdown> {
    const comp = state.competitors.find((c) => c.slug === slug)
    const threat = state.threats.find((t) => t.slug === slug)
    const score = threat?.score ?? 0
    const prevScore = threat?.prev_score ?? score
    const dist = comp?.distance_m ?? null
    const distancePts = dist == null ? 0 : dist <= 300 ? 18 : dist <= 500 ? 14 : dist <= 800 ? 10 : dist <= 1500 ? 6 : 3
    const cuts = state.insights.map((i) => i.change).filter((c) => c.competitor_slug === slug && c.kind === 'price_down')
    const dropsPts = Math.min(20, cuts.length * 10)
    const opening = state.signals.find((s) => s.competitor_slug === slug && s.type === 'opening')
    const openingPts = opening ? 10 : 0
    const compCells = state.grid.cells.filter((c) => c.slug === slug && c.delta_pct != null)
    const avgGapPct = compCells.length
      ? Math.round(compCells.reduce((acc, c) => acc + -(c.delta_pct ?? 0), 0) / compCells.length)
      : 0
    const gapPts = Math.max(0, Math.min(40, Math.round(avgGapPct * 2)))
    return {
      slug,
      name: comp?.name ?? threat?.name ?? slug,
      distance_m: dist,
      score,
      prev_score: prevScore,
      factors: [
        { key: 'distance', label: 'Distance', points: distancePts, max: 20, evidence: dist != null ? `${dist} m from you` : 'Distance unknown' },
        { key: 'drops', label: 'Price cuts, last 14 days', points: dropsPts, max: 20, evidence: cuts.map((c) => c.summary).join('; ') || 'No price cuts in the last 14 days' },
        { key: 'opening', label: 'New café nearby', points: openingPts, max: 10, evidence: opening ? opening.headline : 'No new openings nearby', demo: Boolean(opening?.demo) },
        { key: 'gap', label: 'Price gap vs you', points: gapPts, max: 40, evidence: compCells.length ? `Across ${compCells.length} shared items they average ${Math.abs(avgGapPct)}% ${avgGapPct >= 0 ? 'below' : 'above'} you` : 'No shared items to compare yet' },
        { key: 'reviews', label: 'Review trend', points: 0, max: 10, evidence: 'No review data tracked yet' },
      ],
    }
  },

  async emailAccount(): Promise<EmailAccountOut> {
    return { configured: false, provider: null, email: null, display_name: null, smtp_host: null, smtp_port: null, help_url: null }
  },

  async emailAccountGuess(): Promise<{ smtp_host: string | null; smtp_port: number | null; help_url: string | null }> {
    return { smtp_host: null, smtp_port: null, help_url: null }
  },

  /** Live browser-side setup workflow: reads website name, geocodes with Nominatim/Photon, finds nearby businesses via Overpass. */
  async setup(body: { website?: string; name?: string; address?: string; category?: string }): Promise<{ ok: boolean }> {
    setupAbort?.abort()
    const ctrl = new AbortController()
    setupAbort = ctrl
    const steps: SetupStep[] = []
    const push = (running = true, error: string | null = null) => {
      const next: SetupState = { running, steps: clone(steps), error, input: body }
      state.setup = next
      emit({ type: 'setup_progress', payload: next })
    }
    const setStep = (key: string, status: SetupStep['status'], text: string) => {
      const idx = steps.findIndex((s) => s.key === key)
      if (idx >= 0) steps[idx] = { key, status, text }
      else steps.push({ key, status, text })
      push(true, null)
    }

    const CATEGORY_PROFILES: Record<string, {
      label: string
      overpass: (r: number, lat: number, lng: number) => string
      menu: { product: string; price: number }[]
      fallback: { name: string; distance_m: number; url: string | null }[]
    }> = {
      bakery: {
        label: 'bakery',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["shop"="bakery"](around:${r},${lat},${lng});way["shop"="bakery"](around:${r},${lat},${lng});node["amenity"="bakery"](around:${r},${lat},${lng});node["shop"="pastry"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Sourdough Loaf', price: 7.5 },
          { product: 'Croissant', price: 4.25 },
          { product: 'Baguette', price: 4.5 },
          { product: 'Cinnamon Roll', price: 5.0 },
          { product: 'Muffin', price: 3.75 },
          { product: 'Cake Slice', price: 6.5 },
        ],
        fallback: [
          { name: 'Flour & Crumb', distance_m: 320, url: null },
          { name: 'Hearthstone Bakehouse', distance_m: 540, url: null },
          { name: 'Golden Crust Bakery', distance_m: 780, url: null },
          { name: 'Morning Rise Patisserie', distance_m: 1050, url: null },
        ],
      },
      pizza: {
        label: 'pizza shop',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["cuisine"~"pizza"](around:${r},${lat},${lng});way["cuisine"~"pizza"](around:${r},${lat},${lng});node["amenity"="fast_food"]["name"~"pizza|pizzeria",i](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Margherita Pizza', price: 15.0 },
          { product: 'Pepperoni Pizza', price: 17.0 },
          { product: 'Cheese Slice', price: 4.0 },
          { product: 'Garlic Knots', price: 6.5 },
          { product: 'Caesar Salad', price: 9.5 },
          { product: 'Soda Can', price: 2.5 },
        ],
        fallback: [
          { name: 'Corner Slice', distance_m: 290, url: null },
          { name: 'Woodfire Pizzeria', distance_m: 610, url: null },
          { name: 'Little Naples', distance_m: 860, url: null },
          { name: 'Brick Oven Pizza', distance_m: 1120, url: null },
        ],
      },
      restaurant: {
        label: 'restaurant',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["amenity"="restaurant"](around:${r},${lat},${lng});way["amenity"="restaurant"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'House Burger', price: 15.5 },
          { product: 'Chicken Wrap', price: 12.75 },
          { product: 'Seasonal Salad', price: 13.0 },
          { product: 'Fries', price: 5.5 },
          { product: 'Soup of the Day', price: 7.5 },
          { product: 'Soft Drink', price: 3.25 },
        ],
        fallback: [
          { name: 'Bistro Nine', distance_m: 250, url: null },
          { name: 'Oak Street Kitchen', distance_m: 510, url: null },
          { name: 'Market Grill', distance_m: 790, url: null },
          { name: 'The Corner Table', distance_m: 1090, url: null },
        ],
      },
      grocery: {
        label: 'grocery store',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["shop"~"supermarket|convenience|greengrocer"](around:${r},${lat},${lng});way["shop"~"supermarket|convenience|greengrocer"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Milk 1L', price: 4.5 },
          { product: 'Dozen Eggs', price: 5.25 },
          { product: 'White Bread', price: 3.95 },
          { product: 'Apples 1kg', price: 4.75 },
          { product: 'Olive Oil', price: 11.5 },
          { product: 'Cheddar Block', price: 6.5 },
        ],
        fallback: [
          { name: 'Fresh Market Co.', distance_m: 340, url: null },
          { name: 'Neighborhood Grocer', distance_m: 620, url: null },
          { name: 'Greenleaf Pantry', distance_m: 890, url: null },
          { name: 'Harvest Corner', distance_m: 1150, url: null },
        ],
      },
      salon: {
        label: 'salon',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["shop"~"hairdresser|beauty"](around:${r},${lat},${lng});way["shop"~"hairdresser|beauty"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Haircut', price: 45.0 },
          { product: 'Wash & Blowout', price: 38.0 },
          { product: 'Color Touch-up', price: 85.0 },
          { product: 'Trim', price: 28.0 },
          { product: 'Deep Conditioning', price: 30.0 },
        ],
        fallback: [
          { name: 'Studio Loom', distance_m: 310, url: null },
          { name: 'Shear & Style', distance_m: 580, url: null },
          { name: 'Crown Hair Bar', distance_m: 840, url: null },
          { name: 'Northside Salon', distance_m: 1100, url: null },
        ],
      },
      cafe: {
        label: 'café',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["amenity"~"cafe|coffee_shop"](around:${r},${lat},${lng});way["amenity"~"cafe|coffee_shop"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Latte', price: 4.75 },
          { product: 'Cappuccino', price: 4.5 },
          { product: 'Americano', price: 3.5 },
          { product: 'Cold Brew', price: 4.95 },
          { product: 'Matcha Latte', price: 5.5 },
          { product: 'Croissant', price: 4.25 },
        ],
        fallback: [
          { name: 'Daily Grind', distance_m: 280, url: null },
          { name: 'Bean There', distance_m: 520, url: null },
          { name: 'Roast & Co.', distance_m: 790, url: null },
          { name: 'Corner Espresso', distance_m: 1020, url: null },
        ],
      },
      general: {
        label: 'business',
        overpass: (r, lat, lng) => `[out:json][timeout:6];(node["shop"](around:${r},${lat},${lng});node["amenity"~"cafe|restaurant|fast_food"](around:${r},${lat},${lng}););out center 15;`,
        menu: [
          { product: 'Standard Item', price: 12.0 },
          { product: 'Signature Item', price: 18.0 },
          { product: 'Starter Pack', price: 25.0 },
          { product: 'Add-on', price: 6.0 },
        ],
        fallback: [
          { name: 'Downtown Neighbor Co.', distance_m: 380, url: null },
          { name: 'Main Street Supply', distance_m: 640, url: null },
          { name: 'Local Collective', distance_m: 920, url: null },
        ],
      },
    }

    const detectCategory = (rawName: string, rawCat: string, rawUrl: string): keyof typeof CATEGORY_PROFILES => {
      const hay = `${rawCat} ${rawName} ${rawUrl}`.toLowerCase()
      if (/bak|bread|pastry|patisser|bagel|donut|doughnut|cupcake|cake|pie|croissant/.test(hay)) return 'bakery'
      if (/pizza|pizzeria|slice/.test(hay)) return 'pizza'
      if (/salon|hair|barber|beauty|spa|nail/.test(hay)) return 'salon'
      if (/groc|market|supermarket|mart|pantry|bodega|produce/.test(hay)) return 'grocery'
      if (/restaur|bistro|grill|diner|kitchen|taco|sushi|burger|ramen|pub|eatery/.test(hay)) return 'restaurant'
      if (/caf[eé]|coffee|roast|espresso|tea|matcha|brew/.test(hay)) return 'cafe'
      return rawCat.trim() ? 'general' : 'general'
    }

    ;(async () => {
      try {
        const cleanSite = body.website?.trim()
          ? (/^https?:\/\//i.test(body.website.trim()) ? body.website.trim() : `https://${body.website.trim()}`)
          : null
        const hostName = cleanSite
          ? cleanSite.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
          : ''
        const bizName = body.name?.trim() || hostName || 'Your Business'
        const addr = body.address?.trim() || ''
        const catKey = detectCategory(bizName, body.category ?? '', cleanSite ?? '')
        const profile = CATEGORY_PROFILES[catKey]

        setStep('site', 'running', cleanSite ? `Checking ${cleanSite.replace(/^https?:\/\//, '')}…` : `Setting up ${bizName} (${profile.label})…`)
        await new Promise((r) => setTimeout(r, 300))
        if (ctrl.signal.aborted) return
        setStep('site', 'done', cleanSite ? `Using ${bizName} · ${profile.label}` : `${bizName} · detected type: ${profile.label}`)

        // Step 2: Geocode via OpenStreetMap Nominatim, fallback to Photon
        let lat: number | null = null
        let lng: number | null = null
        let resolvedAddr = addr || 'Local area'
        const geoQuery = addr || `${bizName}`
        setStep('geo', 'running', `Finding location for “${geoQuery}” via OpenStreetMap…`)
        try {
          const nom = (await fetchJsonWithTimeout(
            `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(geoQuery)}`,
            { headers: { Accept: 'application/json' } },
            4500,
          )) as { lat: string; lon: string; display_name: string }[]
          if (nom?.[0]) {
            lat = parseFloat(nom[0].lat)
            lng = parseFloat(nom[0].lon)
            resolvedAddr = nom[0].display_name.split(',').slice(0, 3).join(',').trim()
          }
        } catch {
          try {
            const ph = (await fetchJsonWithTimeout(
              `https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(geoQuery)}`,
              {},
              4500,
            )) as { features?: { geometry: { coordinates: [number, number] }; properties: { name?: string; city?: string; street?: string } }[] }
            const f = ph.features?.[0]
            if (f) {
              lng = f.geometry.coordinates[0]
              lat = f.geometry.coordinates[1]
              resolvedAddr = [f.properties.street || f.properties.name, f.properties.city].filter(Boolean).join(', ') || geoQuery
            }
          } catch {
            // Leave coordinates null and use category-matched estimates below
          }
        }
        if (ctrl.signal.aborted) return
        setStep('geo', 'done', lat != null ? `Located near ${resolvedAddr}` : `No exact map pin for “${geoQuery}” — matching by business type (${profile.label})`)

        // Step 3: Nearby search via OpenStreetMap Overpass API (widening from 1200 m to 3000 m if sparse)
        let nearby: { name: string; distance_m: number; url: string | null }[] = []
        if (lat != null && lng != null) {
          setStep('nearby', 'running', `Searching for nearby ${profile.label} competitors via OpenStreetMap…`)
          for (const radius of [1200, 3000]) {
            try {
              const q = profile.overpass(radius, lat, lng)
              const data = (await fetchJsonWithTimeout(
                `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`,
                {},
                6000,
              )) as { elements?: { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] }
              const seen = new Set<string>([bizName.toLowerCase()])
              const found: { name: string; distance_m: number; url: string | null }[] = []
              for (const el of data.elements ?? []) {
                const nm = el.tags?.name?.trim()
                const elLat = el.lat ?? el.center?.lat
                const elLon = el.lon ?? el.center?.lon
                if (!nm || elLat == null || elLon == null || seen.has(nm.toLowerCase())) continue
                seen.add(nm.toLowerCase())
                found.push({
                  name: nm,
                  distance_m: haversineMeters(lat, lng, elLat, elLon),
                  url: el.tags?.website || el.tags?.['contact:website'] || null,
                })
              }
              nearby = found.sort((a, b) => a.distance_m - b.distance_m).slice(0, 8)
              if (nearby.length >= 3) break
            } catch {
              // continue to widen or fallback
            }
          }
        }
        if (ctrl.signal.aborted) return

        // Step 4: Replace the business, menu, and competitors cleanly for this category (never recycle old café rows)
        const usingLive = nearby.length > 0
        const chosen = usingLive ? nearby : profile.fallback
        state.business = { name: bizName, website: cleanSite, address: resolvedAddr, lat, lng, category: catKey, radius_m: 1200 }
        state.our_menu = profile.menu.map((m, i) => ({ id: i + 1, product: m.product, price: m.price, size_oz: null }))
        state.competitors = chosen.map((n, i) => ({
          id: Date.now() + i,
          name: n.name,
          slug: n.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `comp-${i}`,
          kind: n.url ? 'web' : 'listed',
          url: n.url,
          phone: null,
          distance_m: n.distance_m,
          last_checked_at: new Date().toISOString(),
          status: 'ok',
        }))
        compPrices = {}
        historyOverrides = {}
        for (const c of state.competitors) {
          compPrices[c.slug] = generateSamplePricesFor(c.name)
        }
        state.grid = { products: [], columns: [], cells: [] }
        state.signals = []
        state.insights = []
        state.contacts = []
        rebuildGrid()
        if (state.competitors[0] && state.our_menu[0]) {
          const topSlug = state.competitors[0].slug
          const firstProduct = state.our_menu[0].product
          const sampleCell = state.grid.cells.find((c) => c.slug === topSlug && c.product === firstProduct && c.price != null)
          if (sampleCell && sampleCell.price != null) {
            sampleCell.prev_price = +(sampleCell.price + 0.35).toFixed(2)
            sampleCell.changed_at = new Date(Date.now() - 86_400_000).toISOString()
          }
        }
        recomputeAllThreats()

        setStep(
          'nearby',
          'done',
          usingLive
            ? `Found ${chosen.length} real nearby ${profile.label} competitor${chosen.length === 1 ? '' : 's'} via OpenStreetMap`
            : `No live OpenStreetMap hits for this area — added ${chosen.length} sample ${profile.label} competitors (add a street/city or use + Add competitor for exact locals)`,
        )
        setStep('prices', 'done', `Built ${profile.label} price grid with ${state.our_menu.length} items (update any price in chat or via + Add competitor)`)
        state.last_scan_at = new Date().toISOString()
        push(false, null)
        emit({ type: 'state_reset', payload: {} })
      } catch (err) {
        if (!ctrl.signal.aborted) {
          push(false, (err as Error).message || 'Setup did not finish. Try again.')
        }
      }
    })()

    return { ok: true }
  },

  async setupCancel(): Promise<{ stopped: boolean }> {
    if (setupAbort) {
      setupAbort.abort()
      setupAbort = null
      const next: SetupState = { running: false, steps: state.setup?.steps ?? [], error: 'Stopped. Edit your details and run again.' }
      state.setup = next
      emit({ type: 'setup_progress', payload: next })
      return { stopped: true }
    }
    return { stopped: false }
  },

  /** Real-time conversational analyst: handles price updates, adding competitors, research, and any question. */
  async query(text: string): Promise<QueryOut> {
    const q = text.trim()
    const lower = q.toLowerCase()
    const now = new Date().toISOString()
    const nameOf = (slug: string) => state.competitors.find((c) => c.slug === slug)?.name ?? slug

    // 1. Add / track a competitor via URL
    const urlMatch = q.match(/https?:\/\/[^\s]+/i)
    if (urlMatch) {
      const url = urlMatch[0].replace(/[),.;]+$/, '')
      const rawDomain = url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].split('.')[0]
      const bizName = rawDomain.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
      const added = await this.addCompetitor({ name: bizName, url, fill_sample: true })
      return {
        kind: 'tracked',
        text: `Added ${added.name} to your price grid, threat strip, and price history chart.`,
        bullets: [`Website: ${url}`, 'Using starting comparison estimates until a live scraper backend is connected.'],
        sources: [{ label: added.name, url }],
        question: q,
        at: now,
        competitor: added.slug,
        offline: true,
      }
    }

    // 2. Add / track a competitor by name ("add Pilot Coffee", "track Blue Bottle")
    const addMatch = q.match(/^(?:add|track|watch|follow|enter)\s+(?:competitor\s+|business\s+|shop\s+|caf[eé]\s+)?(.+?)$/i)
    if (addMatch && !/^(my|our)\s+/i.test(addMatch[1]) && !/\$\s*\d/.test(addMatch[1])) {
      const bizName = addMatch[1].replace(/[.?!"']+$/, '').trim()
      if (bizName.length >= 2) {
        const added = await this.addCompetitor({ name: bizName, fill_sample: true })
        const cells = state.grid.cells.filter((c) => c.slug === added.slug).slice(0, 3)
        return {
          kind: 'tracked',
          text: `Added ${added.name} (${added.distance_m}m away) to the table, threat strip, and chart.`,
          bullets: cells.map((c) => `${c.product}: $${c.price?.toFixed(2)} (${c.delta_pct != null ? `${c.delta_pct > 0 ? '+' : ''}${Math.round(c.delta_pct)}% vs you` : 'baseline'})`),
          sources: [{ label: 'Live dashboard state' }],
          question: q,
          at: now,
          competitor: added.slug,
          offline: true,
        }
      }
    }

    // 3. Research a business ("research Pilot Coffee", "look up Corner Bean")
    const researchMatch = q.match(/^(?:research|look ?up|investigate)\s+(.+)$/i)
    if (researchMatch) {
      const target = researchMatch[1].replace(/[.?!"']+$/, '').trim()
      await this.mentions({ text: `research ${target}`, source: 'debug' })
      return {
        kind: 'research',
        text: `Looking up ${target}. A research card will drop into this feed in a moment.`,
        bullets: ['Check the Research tab anytime to review past lookups.'],
        sources: [],
        question: q,
        at: now,
        research: [target],
        offline: true,
      }
    }

    // 4. Update YOUR prices ("our latte is $4.75, cappuccino $4.50", "change my drip coffee to $3.00")
    if (/\b(our|my|set|update|change|price)\b/i.test(lower) && /\d+(?:\.\d{1,2})?/.test(q) && !/should i/i.test(lower)) {
      const pairs = parsePricePairs(q)
      if (pairs.length > 0) {
        for (const p of pairs) {
          const hit = state.our_menu.find((m) => m.product.toLowerCase() === p.product.toLowerCase())
          if (hit) hit.price = p.price
          else state.our_menu.push({ id: Date.now() + Math.floor(Math.random() * 1000), product: p.product, price: p.price, size_oz: null })
        }
        const grid = rebuildGrid()
        const threats = recomputeAllThreats()
        emit({ type: 'prices_updated', payload: clone(grid) })
        threats.forEach((t) => emit({ type: 'threat_updated', payload: clone(t) }))
        emit({ type: 'state_reset', payload: {} })
        return {
          kind: 'menu',
          text: `Updated ${pairs.length === 1 ? 'your price' : `${pairs.length} of your prices`} and recalculated every comparison.`,
          bullets: pairs.map((p) => `${p.product}: now $${p.price.toFixed(2)}`),
          sources: [{ label: 'Updated price grid' }],
          question: q,
          at: now,
          offline: true,
        }
      }
    }

    // 5. Greetings / Help
    if (/^(hi|hello|hey|yo|good (morning|afternoon|evening)|help|what can you do)\b/i.test(lower)) {
      const top = [...state.threats].sort((a, b) => b.score - a.score)[0]
      return {
        kind: 'answer',
        text: `Hi! I'm watching ${state.competitors.length} competitors across ${state.grid.products.length} items${top ? `. Right now ${top.name} is your biggest threat (${top.score}/100).` : '.'}`,
        bullets: [
          'Update your prices: “our latte is $4.75, cappuccino $4.50”',
          'Add a shop: “add Pilot Coffee” or paste their website link',
          'Ask anything: “who is undercutting me?” or “should I raise my latte price?”',
          'Filter the view: “show me Daily Grind” or “go back”',
        ],
        sources: [{ label: 'Watchdog guide' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 6. Specific competitor mention
    const mentionedComp = state.competitors.find((c) => lower.includes(c.name.toLowerCase()) || lower.includes(c.slug.replace(/-/g, ' ')))
    if (mentionedComp) {
      const threat = state.threats.find((t) => t.slug === mentionedComp.slug)
      const cells = state.grid.cells.filter((c) => c.slug === mentionedComp.slug && c.price != null)
      const cheaper = cells.filter((c) => (c.delta_pct ?? 0) < 0).sort((a, b) => (a.delta_pct ?? 0) - (b.delta_pct ?? 0))
      const pricier = cells.filter((c) => (c.delta_pct ?? 0) > 0)
      const sigs = state.signals.filter((s) => s.competitor_slug === mentionedComp.slug)
      const avgPct = cells.length ? Math.round(cells.reduce((acc, c) => acc + (c.delta_pct ?? 0), 0) / cells.length) : 0
      return {
        kind: 'answer',
        text: `${mentionedComp.name} has a threat score of ${threat?.score ?? '—'}/100${mentionedComp.distance_m != null ? ` (${mentionedComp.distance_m}m away)` : ''}. Across ${cells.length} shared items, they average ${Math.abs(avgPct)}% ${avgPct <= 0 ? 'below' : 'above'} you.`,
        bullets: [
          ...(cheaper.slice(0, 3).map((c) => `Cheaper on ${c.product}: $${c.price?.toFixed(2)} (${Math.round(c.delta_pct ?? 0)}% vs you)`)),
          ...(pricier.length ? [`More expensive on ${pricier.length} item${pricier.length === 1 ? '' : 's'}`] : []),
          ...(sigs.slice(0, 2).map((s) => `News: ${s.headline}`)),
        ],
        sources: [{ label: `${mentionedComp.name} tracked data` }],
        question: q,
        at: now,
        competitor: mentionedComp.slug,
        offline: true,
      }
    }

    // 7. Specific product mention ("should I raise my latte?", "average cappuccino price")
    const mentionedProd = state.grid.products.find((p) => lower.includes(p.toLowerCase()))
    if (mentionedProd) {
      const ours = state.our_menu.find((m) => m.product === mentionedProd)
      const peers = state.grid.cells.filter((c) => c.product === mentionedProd && c.slug !== 'us' && c.price != null).sort((a, b) => a.price! - b.price!)
      const avg = peers.length ? peers.reduce((acc, c) => acc + c.price!, 0) / peers.length : ours?.price ?? 0
      const cheapest = peers[0]
      const priciest = peers[peers.length - 1]
      const advice = !ours
        ? `Peers average $${avg.toFixed(2)}.`
        : ours.price < avg - 0.15
          ? `You have room to raise it slightly—you are $${(avg - ours.price).toFixed(2)} below the neighborhood average ($${avg.toFixed(2)}).`
          : ours.price > avg + 0.15
            ? `You are $${(ours.price - avg).toFixed(2)} above the average ($${avg.toFixed(2)}). Consider holding or running a short bundle promo rather than raising further.`
            : `Your $${ours.price.toFixed(2)} price is right near the local average ($${avg.toFixed(2)}).`
      return {
        kind: 'answer',
        text: `${mentionedProd}: ${ours ? `yours is $${ours.price.toFixed(2)}. ` : ''}${advice}`,
        bullets: [
          ...(cheapest ? [`Lowest: ${nameOf(cheapest.slug)} at $${cheapest.price?.toFixed(2)}`] : []),
          ...(priciest && priciest !== cheapest ? [`Highest: ${nameOf(priciest.slug)} at $${priciest.price?.toFixed(2)}`] : []),
          ...peers.slice(0, 4).map((c) => `${nameOf(c.slug)}: $${c.price?.toFixed(2)}${c.delta_pct != null ? ` (${c.delta_pct > 0 ? '+' : ''}${Math.round(c.delta_pct)}%)` : ''}`),
        ],
        sources: [{ label: `${mentionedProd} price comparison` }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 8. Undercutting / cheapest
    if (/undercut|cheaper|cheapest|lowest|beat|underprice/i.test(lower)) {
      const under = state.grid.cells
        .filter((c) => c.slug !== 'us' && c.delta_pct != null && c.delta_pct < 0)
        .sort((a, b) => (a.delta_pct ?? 0) - (b.delta_pct ?? 0))
        .slice(0, 5)
      return {
        kind: 'answer',
        text: under.length
          ? `${nameOf(under[0].slug)} is undercutting you most right now on ${under[0].product} ($${under[0].price?.toFixed(2)}, ${Math.round(under[0].delta_pct ?? 0)}%).`
          : 'No tracked competitor is currently priced below you.',
        bullets: under.map((c) => `${nameOf(c.slug)}: ${c.product} at $${c.price?.toFixed(2)} (${Math.round(c.delta_pct ?? 0)}%)`),
        sources: [{ label: 'Price grid' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 9. Most expensive / highest priced
    if (/expensive|highest|priciest|most costly|above me/i.test(lower)) {
      const over = state.grid.cells
        .filter((c) => c.slug !== 'us' && c.delta_pct != null && c.delta_pct > 0)
        .sort((a, b) => (b.delta_pct ?? 0) - (a.delta_pct ?? 0))
        .slice(0, 5)
      return {
        kind: 'answer',
        text: over.length
          ? `${nameOf(over[0].slug)} is priced highest above you on ${over[0].product} ($${over[0].price?.toFixed(2)}, +${Math.round(over[0].delta_pct ?? 0)}%).`
          : 'None of the tracked competitors are priced above you right now.',
        bullets: over.map((c) => `${nameOf(c.slug)}: ${c.product} at $${c.price?.toFixed(2)} (+${Math.round(c.delta_pct ?? 0)}%)`),
        sources: [{ label: 'Price grid' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 10. Promo / recommendation / strategy
    if (/promo|discount|deal|strategy|should i|what should|advice|recommend|raise|lower/i.test(lower)) {
      const top = [...state.threats].sort((a, b) => b.score - a.score)[0]
      const under = state.grid.cells
        .filter((c) => c.slug !== 'us' && c.delta_pct != null && c.delta_pct < 0)
        .sort((a, b) => (a.delta_pct ?? 0) - (b.delta_pct ?? 0))
      const raiseable = state.grid.products.filter((p) => {
        const ours = state.our_menu.find((m) => m.product === p)
        const peers = state.grid.cells.filter((c) => c.product === p && c.slug !== 'us' && c.price != null)
        if (!ours || !peers.length) return false
        const avg = peers.reduce((a, b) => a + b.price!, 0) / peers.length
        return ours.price < avg - 0.1
      })
      return {
        kind: 'answer',
        text: under.length
          ? `Focus on ${under[0].product}: ${nameOf(under[0].slug)} is ${Math.abs(Math.round(under[0].delta_pct ?? 0))}% below you. A short weekend promo protects regulars better than a permanent cut.`
          : 'Your pricing is competitive across the grid—holding steady makes sense right now.',
        bullets: [
          ...(top ? [`Watch ${top.name} closely (${top.score}/100 threat score).`] : []),
          ...(raiseable.length ? [`Items with room to nudge up slightly: ${raiseable.slice(0, 3).join(', ')}.`] : []),
          'Ask about any specific item (e.g. “should I raise my latte price?”) for exact peer averages.',
        ],
        sources: [{ label: 'Tracked menu comparison' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 11. What changed / news / openings / briefing
    if (/changed|week|today|overnight|news|signal|open|fee|drop|briefing|summary|update/i.test(lower)) {
      const latest = state.insights.slice(0, 3)
      const sigs = state.signals.slice(0, 3)
      return {
        kind: 'answer',
        text: latest.length
          ? latest[0].change.summary
          : sigs.length
            ? `No price cuts logged yet. Latest local news: ${sigs[0].headline}.`
            : `No price changes recorded yet across your ${state.competitors.length} tracked competitors.`,
        bullets: [
          ...latest.map((i) => i.change.summary),
          ...sigs.map((s) => s.headline),
          ...(!latest.length ? ['Tip: Press Ctrl+Shift+D and scan Daily Grind to replay a live price-drop alert.'] : []),
        ],
        sources: [{ label: 'Tracked alerts & news' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 12. Closest / distance
    if (/closest|nearest|distance|near|far|away/i.test(lower)) {
      const sorted = [...state.competitors].filter((c) => c.distance_m != null).sort((a, b) => a.distance_m! - b.distance_m!)
      return {
        kind: 'answer',
        text: sorted.length
          ? `${sorted[0].name} is closest at ${sorted[0].distance_m}m away.`
          : 'No distances are recorded yet.',
        bullets: sorted.slice(0, 5).map((c) => `${c.name}: ${c.distance_m}m away`),
        sources: [{ label: 'Competitor locations' }],
        question: q,
        at: now,
        offline: true,
      }
    }

    // 13. Universal smart fallback — ALWAYS gives a useful real-time answer based on tracked data
    const ranked = [...state.threats].sort((a, b) => b.score - a.score)
    const underTop = state.grid.cells
      .filter((c) => c.slug !== 'us' && c.delta_pct != null && c.delta_pct < 0)
      .sort((a, b) => (a.delta_pct ?? 0) - (b.delta_pct ?? 0))[0]
    return {
      kind: 'answer',
      text: ranked.length
        ? `Based on your current Watchdog data (${state.competitors.length} businesses, ${state.grid.products.length} items): ${ranked[0].name} is your top threat at ${ranked[0].score}/100${underTop ? `, and the biggest undercut is ${nameOf(underTop.slug)} on ${underTop.product} at $${underTop.price?.toFixed(2)}` : ''}.`
        : `You have ${state.competitors.length} competitors tracked right now. Add a business or paste your prices to start comparing.`,
      bullets: [
        ...ranked.slice(0, 3).map((t) => `${t.name}: ${t.score}/100 — ${t.reason.replace(/^Threat[^:]*:\s*/i, '')}`),
        'Try asking about a specific drink, competitor, or say “add <name>” to track a new shop.',
      ],
      sources: [{ label: 'Current dashboard data' }],
      question: q,
      at: now,
      offline: true,
    }
  },

  async reset() {
    state = initState()
    scenarioApplied = false
    compPrices = seedPriceMap(state)
    historyOverrides = {}
    return { ok: true }
  },

  async deleteBusiness() {
    setupAbort?.abort()
    setupAbort = null
    state = {
      our_menu: [],
      competitors: [],
      grid: { products: [], columns: [], cells: [] },
      threats: [],
      insights: [],
      signals: [],
      research: [],
      listening: false,
      last_scan_at: null,
      business: null,
      setup: { running: false, steps: [], error: null },
      contacts: [],
    }
    scenarioApplied = false
    compPrices = {}
    historyOverrides = {}
    emit({ type: 'listening', payload: { on: false } })
    emit({ type: 'state_reset', payload: {} })
    return { ok: true }
  },
}
