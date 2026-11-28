// Local stand-in for shared/fixtures (Person 1). Follows the demo story in §C.9.
// If ../shared/fixtures/*.json exists, fixtures.ts prefers it over this file.
import type {
  ChangeOut, Competitor, GridCell, InsightOut, LiveEvent, OurMenuItem, PriceGrid, ResearchCard, Signal, StateOut, ThreatOut,
} from '@/lib/types'

export const PRODUCTS = ['Latte', 'Cappuccino', 'Drip Coffee', 'Cold Brew', 'Matcha Latte', 'Croissant', 'Blueberry Muffin', 'Breakfast Sandwich']
const SIZES: Record<string, number | null> = {
  Latte: 12, Cappuccino: 8, 'Drip Coffee': 12, 'Cold Brew': 16, 'Matcha Latte': 12, Croissant: null, 'Blueberry Muffin': 4, 'Breakfast Sandwich': null,
}
const OURS = [4.75, 4.25, 2.75, 4.95, 5.25, 3.5, 3.25, 7.5]

const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString()

export const COMPETITORS: Competitor[] = [
  { id: 1, name: 'Daily Grind', slug: 'daily-grind', kind: 'web', url: 'http://localhost:8200/daily-grind', phone: null, distance_m: 250, last_checked_at: ago(0), status: 'ok' },
  { id: 2, name: 'Bean There Café', slug: 'bean-there', kind: 'web', url: 'http://localhost:8200/bean-there', phone: null, distance_m: 600, last_checked_at: ago(0), status: 'ok' },
  { id: 3, name: "Joe's Bakery", slug: 'joes-bakery', kind: 'phone', url: null, phone: '+1-416-555-0134', distance_m: 450, last_checked_at: ago(2), status: 'ok' },
  { id: 4, name: 'Starbucks', slug: 'starbucks', kind: 'seeded', url: null, phone: null, distance_m: 400, last_checked_at: ago(1), status: 'ok' },
]

export const COMP_PRICES: Record<string, (number | null)[]> = {
  'daily-grind': [4.75, 4.1, 2.6, 4.85, 5.1, 3.4, 3.25, 7.25],
  'bean-there': [4.95, 4.4, 2.85, 5.25, 5.45, 3.75, 3.5, 7.95],
  'joes-bakery': [4.5, 4.0, 2.5, null, null, 3.25, 2.95, 6.95],
  starbucks: [5.45, 4.95, 3.15, 5.65, 5.95, 3.95, 3.45, 7.95],
}
const SOURCE: Record<string, string> = { 'daily-grind': 'web', 'bean-there': 'web', 'joes-bakery': 'phone', starbucks: 'seed' }

export function ourMenu(prices = OURS): OurMenuItem[] {
  return PRODUCTS.map((p, i) => ({ id: i + 1, product: p, price: prices[i], size_oz: SIZES[p] }))
}

type Overrides = Record<string, { price: number; prev_price?: number; changed_at?: string }>
export function buildGrid(menu: OurMenuItem[], prices = COMP_PRICES, overrides: Overrides = {}): PriceGrid {
  const columns = [{ slug: 'us', name: "Priya's Café", is_us: true }, ...COMPETITORS.map((c) => ({ slug: c.slug, name: c.name, is_us: false }))]
  const cells: GridCell[] = []
  PRODUCTS.forEach((product, i) => {
    const ours = menu.find((m) => m.product === product)!.price
    const row: GridCell[] = columns.map((col) => {
      const o = overrides[`${col.slug}|${product}`]
      const price = o?.price ?? (col.is_us ? ours : prices[col.slug][i])
      const size = SIZES[product]
      return {
        product, slug: col.slug, price, size_oz: size,
        price_per_oz: price != null && size ? +(price / size).toFixed(3) : null,
        source: col.is_us ? 'us' : SOURCE[col.slug],
        delta_pct: col.is_us || price == null ? null : +(((price - ours) / ours) * 100).toFixed(1),
        cheapest: false,
        changed_at: o?.changed_at ?? null,
        prev_price: o?.prev_price ?? null,
      }
    })
    const min = Math.min(...row.filter((c) => c.price != null).map((c) => c.price!))
    row.forEach((c) => (c.cheapest = c.price === min))
    cells.push(...row)
  })
  return { products: PRODUCTS, columns, cells }
}

export const THREATS: ThreatOut[] = [
  { slug: 'daily-grind', name: 'Daily Grind', score: 48, prev_score: 45, reason: 'Close by (250m), prices 3% below you', sparkline: [40, 41, 42, 42, 44, 45, 48] },
  { slug: 'joes-bakery', name: "Joe's Bakery", score: 34, prev_score: 34, reason: 'Pastries 9% below you, 450m away', sparkline: [33, 34, 33, 34, 34, 34, 34] },
  { slug: 'bean-there', name: 'Bean There Café', score: 22, prev_score: 26, reason: 'Raised cappuccino 2 weeks ago, 600m away', sparkline: [27, 27, 26, 26, 24, 23, 22] },
  { slug: 'starbucks', name: 'Starbucks', score: 18, prev_score: 18, reason: 'Prices 12% above you, 400m away', sparkline: [18, 18, 19, 18, 18, 18, 18] },
]

export const SIGNALS: Signal[] = [
  { id: 1, competitor_id: 1, competitor_slug: 'daily-grind', type: 'opening', headline: "New café 'Corner Bean' opened on Gould St, 200m from Daily Grind", url: null, source: 'demo', at: ago(3), demo: true },
  { id: 2, competitor_id: 1, competitor_slug: 'daily-grind', type: 'hiring', headline: 'Daily Grind posting for 2 baristas', url: null, source: 'demo', at: ago(10), demo: true },
]

const OLD_CHANGE: ChangeOut = {
  id: 1, competitor_slug: 'bean-there', competitor_name: 'Bean There Café', detected_at: ago(14), kind: 'price_up',
  product: 'Cappuccino', before: 4.15, after: 4.4, pct: 6.0, severity: 'medium',
  summary: 'Bean There Café raised its cappuccino from $4.15 to $4.40 (+6%), now 4% above yours.',
}
const OLD_INSIGHT: InsightOut = {
  id: 1, change: OLD_CHANGE, text: 'Bean There is now more expensive than you on cappuccino. No action needed.', connection: null,
  sources: [{ type: 'change', id: 1, label: 'Bean There cappuccino +6%' }],
  actions: [
    { id: 1, insight_id: 1, kind: 'hold', label: 'Hold at $4.25: you are already cheaper', status: 'approved', draft: null },
  ],
}

export function initialState(): StateOut {
  const menu = ourMenu()
  return {
    our_menu: menu, competitors: COMPETITORS, grid: buildGrid(menu), threats: THREATS,
    insights: [OLD_INSIGHT], signals: SIGNALS, research: [], listening: false, last_scan_at: new Date(Date.now() - 8000).toISOString(),
  }
}

// --- Main scenario: Daily Grind cuts latte to $3.95 + adds a $0.50 oat-milk fee ---
export function mainScenarioEvents(menu: OurMenuItem[]): LiveEvent[] {
  const now = new Date().toISOString()
  const latte: ChangeOut = {
    id: 101, competitor_slug: 'daily-grind', competitor_name: 'Daily Grind', detected_at: now, kind: 'price_down',
    product: 'Latte', before: 4.75, after: 3.95, pct: -16.8, severity: 'high',
    summary: 'Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 17% below yours.',
  }
  const fee: ChangeOut = {
    id: 102, competitor_slug: 'daily-grind', competitor_name: 'Daily Grind', detected_at: now, kind: 'fee_added',
    product: null, before: null, after: '$0.50 oat-milk fee', pct: null, severity: 'high',
    summary: 'Daily Grind added a $0.50 oat-milk fee.',
  }
  const insight: InsightOut = {
    id: 101, change: latte,
    text: 'Daily Grind is now $0.80 cheaper than you on lattes, your best-selling drink.',
    connection: 'Daily Grind cut its latte 3 days after Corner Bean opened 200m away.',
    sources: [
      { type: 'change', id: 101, label: 'Daily Grind latte −17%' },
      { type: 'signal', id: 1, label: 'Corner Bean opening' },
    ],
    actions: [
      { id: 101, insight_id: 101, kind: 'match', label: 'Match: latte $3.95', status: 'suggested', draft: null },
      { id: 102, insight_id: 101, kind: 'promo', label: 'Weekend latte $3.75 Sat–Sun', status: 'suggested', draft: null },
      { id: 103, insight_id: 101, kind: 'hold', label: 'Hold at $4.75: their oat-milk fee narrows the gap', status: 'suggested', draft: null },
    ],
  }
  const grid = buildGrid(menu, COMP_PRICES, { 'daily-grind|Latte': { price: 3.95, prev_price: 4.75, changed_at: now } })
  return [
    { type: 'scan_started', payload: { slug: 'daily-grind' } },
    { type: 'change_detected', payload: latte },
    { type: 'change_detected', payload: fee },
    { type: 'prices_updated', payload: grid },
    { type: 'scan_finished', payload: { slug: 'daily-grind', changes: 2, ms: 412 } },
    { type: 'ui_action', payload: { action: 'highlight', params: { competitor: 'daily-grind', product: 'Latte' }, toast: '' } },
    { type: 'insight', payload: insight },
    { type: 'threat_updated', payload: { slug: 'daily-grind', name: 'Daily Grind', score: 74, prev_score: 48, reason: 'Threat ↑: prices 17% below you, cut latte this week', sparkline: [41, 42, 42, 44, 45, 48, 74] } },
  ]
}

export function pilotResearch(): ResearchCard {
  return {
    id: 201, mention_id: 201, name: 'Pilot Coffee', status: 'ready',
    summary: 'Mock fixture: Toronto coffee roaster and café chain. The live backend researches this with sources.',
    distance_m: 650, prices: [{ product: 'Latte', price: 5.25 }, { product: 'Drip Coffee', price: 3.25 }],
    news: [{ headline: 'Pilot Coffee Roasters — locations', url: 'https://pilotcoffeeroasters.com', source: 'pilotcoffeeroasters.com' }],
    threat_estimate: 35, created_at: new Date().toISOString(),
  }
}
