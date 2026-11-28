import { create } from 'zustand'
import type {
  AnswerOut, ChangeOut, Competitor, HoverContext, InsightOut, OurMenuItem, PriceGrid,
  Business, ContactOut, QueryOut, ResearchCard, SetupState, Signal, StateOut, ThreatOut,
} from '@/lib/types'

/**
 * Dashboard view. Person 6's timeline reads `view.competitor`, `view.product`, `view.days`
 * and `view.fullscreen === 'timeline'`. Voice `ui_action` events change it (see state/view.ts).
 */
export interface ViewState {
  competitor: string | null // slug, null = all
  product: string
  days: number
  fullscreen: 'timeline' | 'grid' | null
  compare: string[] | null // slugs
  open: string | null // 'alerts' | 'research' | competitor slug
}
export const DEFAULT_VIEW: ViewState = {
  competitor: null, product: 'Latte', days: 30, fullscreen: null, compare: null, open: null,
}

export interface Toast { id: number; kind: 'voice' | 'ui' | 'error' | 'info' | 'success'; text: string; ttl: number }
export interface Mention { entity: string; source: string; at: string }
export interface AnswerBubble extends AnswerOut { id: number; question?: string; rings: string[] }

export type Mode = 'connecting' | 'live' | 'mock'

/** One typed question and its result, newest first. Kept in localStorage. */
export interface QueryEntry { id: number; text: string; status: 'pending' | 'done' | 'failed'; result?: QueryOut; at: string }
const QUERY_KEY = 'sg-queries'
/** Answers belong to one business: switching business (or old demo data) must not show stale answers. */
let queryOwner = ''
const ownerOf = (b: Business | null | undefined) => (b ? (b.website || b.name || '').toLowerCase() : '')
function loadQueries(owner: string): QueryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(QUERY_KEY) || 'null') as { owner?: string; items?: QueryEntry[] } | null
    if (!raw || Array.isArray(raw) || raw.owner !== owner || !Array.isArray(raw.items)) return []
    return raw.items.filter((x) => x.status === 'done').slice(0, 30)
  } catch { return [] }
}
export function saveQueries(q: QueryEntry[]) {
  const items = q.filter((x) => x.status === 'done').slice(0, 30)
  try { localStorage.setItem(QUERY_KEY, JSON.stringify({ owner: queryOwner, items })) } catch { /* quota */ }
}

interface Store {
  mode: Mode
  wsConnected: boolean
  loaded: boolean
  backendOnline: boolean

  our_menu: OurMenuItem[]
  competitors: Competitor[]
  grid: PriceGrid | null
  threats: ThreatOut[]
  insights: InsightOut[]
  signals: Signal[]
  research: ResearchCard[]
  listening: boolean
  last_scan_at: string | null

  /** change_detected events whose insight hasn't arrived yet */
  pendingChanges: ChangeOut[]
  mentions: Mention[]
  /** "slug|product" → expiry ms */
  flashing: Record<string, number>
  scanning: Record<string, boolean>

  hover: HoverContext | null
  prevHover: HoverContext | null
  askPending: { question?: string; rings: string[]; since: number } | null
  answer: AnswerBubble | null

  view: ViewState
  viewHistory: ViewState[]
  highlight: { key: string; until: number } | null

  toasts: Toast[]
  muted: boolean
  debugOpen: boolean
  /** last approved action id, for the green "approved" state */
  justApproved: number | null
  queries: QueryEntry[]
  business: Business | null
  setup: SetupState
  contacts: ContactOut[]
  emailProvider: 'brevo' | 'smtp' | null
  emailFrom: string | null
  /** the Email settings dialog */
  settingsOpen: boolean
  /** the owner went back to change their website (setup screen over an existing business) */
  setupOpen: boolean
  /** id of the email being reviewed in the dialog */
  emailOpen: number | null
}

export const useStore = create<Store>(() => ({
  mode: 'connecting',
  wsConnected: false,
  loaded: false,
  backendOnline: false,

  our_menu: [], competitors: [], grid: null, threats: [], insights: [], signals: [], research: [],
  listening: false, last_scan_at: null,

  pendingChanges: [], mentions: [], flashing: {}, scanning: {},

  hover: null, prevHover: null, askPending: null, answer: null,

  view: DEFAULT_VIEW, viewHistory: [], highlight: null,

  toasts: [],
  muted: localStorage.getItem('sg-muted') === '1',
  debugOpen: false,
  justApproved: null,
  queries: [],
  business: null,
  setup: { running: false, steps: [], error: null },
  contacts: [],
  emailProvider: null,
  emailFrom: null,
  settingsOpen: false,
  setupOpen: false,
  emailOpen: null,
}))

export const set = useStore.setState

/** Home: the dashboard as it first opens. Closes setup and dialogs, clears filters and answers. */
export function goHome() {
  useStore.setState({
    setupOpen: false, emailOpen: null, settingsOpen: false, answer: null, askPending: null, highlight: null,
    view: DEFAULT_VIEW, viewHistory: [],
  })
  document.querySelectorAll('[data-scroll-home]').forEach((el) => el.scrollTo({ top: 0, behavior: 'smooth' }))
}
export const get = useStore.getState

export function loadState(s: StateOut) {
  const owner = ownerOf(s.business)
  if (owner !== queryOwner || !get().loaded) {
    queryOwner = owner
    set({ queries: loadQueries(owner), answer: null })
  }
  set({
    our_menu: s.our_menu ?? [],
    competitors: s.competitors ?? [],
    grid: s.grid ?? null,
    threats: s.threats ?? [],
    insights: s.insights ?? [],
    signals: s.signals ?? [],
    research: s.research ?? [],
    listening: !!s.listening,
    last_scan_at: s.last_scan_at ?? null,
    business: s.business ?? null,
    setup: s.setup ?? { running: false, steps: [], error: null },
    contacts: s.contacts ?? [],
    emailProvider: s.email_provider ?? null,
    emailFrom: s.email_from ?? null,
    pendingChanges: [],
    mentions: [],
    loaded: true,
  })
}

let toastId = 1
export function toast(text: string, kind: Toast['kind'] = 'info', ttl = 4000) {
  const t: Toast = { id: toastId++, kind, text, ttl }
  set((s) => ({ toasts: [...s.toasts.slice(-3), t] }))
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), ttl)
}

export const cellKey = (slug: string, product: string) => `${slug}|${product}`

/** Accepts a slug or a display name ("Daily Grind") and returns the slug. */
export function resolveSlug(nameOrSlug: unknown): string | null {
  if (typeof nameOrSlug !== 'string' || !nameOrSlug) return null
  const q = nameOrSlug.toLowerCase().replace(/[’']/g, '').replace(/é/g, 'e').trim()
  const norm = (x: string) => x.toLowerCase().replace(/[’']/g, '').replace(/é/g, 'e')
  const cs = get().competitors
  const hit =
    cs.find((c) => c.slug === q) ||
    cs.find((c) => norm(c.name) === q) ||
    cs.find((c) => norm(c.name).includes(q) || q.includes(norm(c.name).replace(/ cafe$/, '')))
  return hit?.slug ?? q.replace(/\s+/g, '-')
}

export function resolveProduct(p: unknown): string | null {
  if (typeof p !== 'string' || !p) return null
  const products = get().grid?.products ?? []
  const q = p.toLowerCase()
  return products.find((x) => x.toLowerCase() === q) || products.find((x) => x.toLowerCase().includes(q)) || p
}
