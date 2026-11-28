// Mirrors SIGNALGRID-PLAN.md §C.5–§C.7 exactly. Contract changes go through Person 1.

export type Severity = 'low' | 'medium' | 'high'
export type ChangeKind =
  | 'price_down' | 'price_up' | 'item_added' | 'item_removed'
  | 'shrinkflation' | 'fee_added' | 'fee_removed' | 'policy_changed'

export interface Competitor {
  id: number
  name: string
  slug: string
  kind: 'web' | 'phone' | 'seeded' | 'listed'
  url: string | null
  phone: string | null
  distance_m: number | null
  last_checked_at: string | null
  status: 'ok' | 'error' | 'checking' | 'no_prices'
}

export interface OurMenuItem { id: number; product: string; price: number; size_oz: number | null }

export type HoverKind = 'price_cell' | 'chart_point' | 'competitor_card' | 'news_marker' | 'alert' | 'research_card'
export interface HoverContext {
  element_id: string
  kind: HoverKind
  competitor?: string
  product?: string
  date?: string
  value?: number | string
  label: string
}

export interface ChangeOut {
  id: number
  competitor_slug: string
  competitor_name: string
  detected_at: string
  kind: ChangeKind
  product: string | null
  before: number | string | null
  after: number | string | null
  pct: number | null
  severity: Severity
  summary: string
}

export interface GridColumn { slug: string; name: string; is_us: boolean }
export interface GridCell {
  product: string
  slug: string
  price: number | null
  size_oz: number | null
  price_per_oz: number | null
  source: 'web' | 'phone' | 'seed' | 'us' | string
  delta_pct: number | null
  cheapest: boolean
  changed_at?: string | null
  prev_price?: number | null
}
export interface PriceGrid { products: string[]; columns: GridColumn[]; cells: GridCell[] }

export interface ThreatFactor { key: string; label: string; points: number; max: number; evidence: string; demo?: boolean }
export interface ThreatBreakdown { slug: string; name: string; distance_m: number | null; score: number; prev_score: number; factors: ThreatFactor[] }
export interface ThreatOut { slug: string; name: string; score: number; prev_score: number; reason: string; sparkline: number[] }

export interface Source { type: string; id: number | string; label: string }

export interface ActionDraft { new_price?: number; product?: string; promo_post?: string; email?: string }
export interface ActionOut {
  id: number
  insight_id: number
  kind: 'match' | 'promo' | 'hold'
  label: string
  status: 'suggested' | 'awaiting_approval' | 'approved' | 'dismissed'
  draft: ActionDraft | null
}

export interface InsightOut {
  id: number
  change: ChangeOut
  text: string
  connection: string | null
  sources: Source[]
  actions: ActionOut[]
}

export interface Signal {
  id: number
  competitor_id?: number | null
  competitor_slug?: string | null
  competitor_name?: string | null
  type: 'news' | 'opening' | 'review' | 'hiring'
  headline: string
  url: string | null
  source: string
  at: string
  demo: boolean
}

export interface ResearchCard {
  id: number
  mention_id: number
  name: string
  status: 'researching' | 'ready' | 'not_found'
  summary: string
  distance_m: number | null
  prices: unknown
  news: { headline: string; url: string; source: string }[]
  threat_estimate: number | null
  created_at: string
}

export interface QuerySource { label: string; url?: string | null }
/** POST /api/query: the type-anything box (see backend/app/query.py). */
export interface QueryOut {
  kind: 'answer' | 'tracked' | 'menu' | 'research' | 'error'
  text: string
  bullets: string[]
  sources: QuerySource[]
  question: string
  at: string
  competitor?: string
  research?: string[]
  offline?: boolean
}

export interface AnswerOut { answer: string; sources: Source[]; anchor: string | null }

export type UiActionName = 'filter' | 'zoom' | 'compare' | 'open' | 'back' | 'fullscreen' | 'highlight'
export interface UiAction { action: UiActionName; params: Record<string, unknown>; toast: string }

export interface StateOut {
  our_menu: OurMenuItem[]
  competitors: Competitor[]
  grid: PriceGrid
  threats: ThreatOut[]
  insights: InsightOut[]
  signals: Signal[]
  research: ResearchCard[]
  listening: boolean
  last_scan_at: string | null
  business?: Business | null
  setup?: SetupState
  contacts?: ContactOut[]
  email_provider?: 'brevo' | 'smtp' | null
  email_from?: string | null
}

/** Where price-request emails are sent from. Never includes the password. */
export interface EmailAccountOut {
  configured: boolean; provider: 'smtp' | 'brevo' | null; email: string | null; display_name: string | null
  smtp_host: string | null; smtp_port: number | null; help_url?: string | null
}

/** A drafted email asking a competitor for prices (backend/app/contact.py). Sent only on the owner's click. */
export interface ContactOut {
  id: number; competitor_slug: string | null; competitor_name: string | null
  to: string | null; subject: string; body: string
  status: 'no_email' | 'draft' | 'sent' | 'failed' | 'replied'; error: string | null; sent_at: string | null
}

/** The owner's business, set up from their website (backend/app/discover.py). */
export interface Business {
  name: string; website: string | null; address: string | null
  lat: number | null; lng: number | null; category: string; radius_m: number
}
export interface SetupStep { key: string; status: 'running' | 'done' | 'failed'; text: string }
export interface SetupState {
  running: boolean; steps: SetupStep[]; error: string | null
  input?: { website?: string | null; name?: string | null; address?: string | null }
}

export interface HistorySeries { competitor: string; product: string; points: { at: string; price: number }[] }

// §C.7.2 WebSocket events
export interface EventMap {
  scan_started: { slug: string }
  scan_finished: { slug: string; changes: number | ChangeOut[]; ms: number }
  change_detected: ChangeOut
  prices_updated: PriceGrid
  signal: Signal
  threat_updated: ThreatOut
  insight: InsightOut
  action_suggested: ActionOut[]
  awaiting_approval: ActionOut
  approved: ActionOut
  mention_detected: { entity: string; source: string }
  research_ready: ResearchCard
  answer: AnswerOut
  ui_action: UiAction
  listening: { on: boolean }
  setup_progress: SetupState
  voice_command: { tool: string; text: string; at: string }
  speak: { text: string }
  error: { where: string; message: string }
  heartbeat: Record<string, unknown>
  hello: Record<string, unknown>
  state_reset: Record<string, unknown>
  toast: { text: string }
  call_started: unknown
  call_transcript: unknown
  call_ended: unknown
}
export type EventType = keyof EventMap
export type LiveEvent = { [K in EventType]: { type: K; payload: EventMap[K] } }[EventType]
