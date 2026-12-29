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

const MY_BIZ_KEY = 'sg-my-businesses'
export const DEMO_BUSINESS: Business = {
  name: "Priya's Café",
  website: null,
  address: 'Toronto, ON',
  lat: 43.6577,
  lng: -79.3788,
  category: 'cafe',
  radius_m: 1200,
}

export function isDemoBusiness(b: Business | null | undefined): boolean {
  if (!b) return false
  const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/é/g, 'e').trim()
  return norm(b.name) === norm(DEMO_BUSINESS.name)
}

function loadSavedBusinesses(): Business[] {
  try {
    const raw = JSON.parse(localStorage.getItem(MY_BIZ_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((b) => b && typeof b.name === 'string' && !isDemoBusiness(b)) : []
  } catch { return [] }
}

function saveBusinesses(list: Business[]) {
  try { localStorage.setItem(MY_BIZ_KEY, JSON.stringify(list.filter((b) => !isDemoBusiness(b)))) } catch { /* quota */ }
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
  /** exact element locked while holding Space to ask out loud */
  askTarget: HoverContext | null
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
  /** modal to add/switch your own businesses (supports owning more than one business) */
  addBusinessOpen: boolean
  /** modal to manually add a specific competitor (even outside auto-discovery) */
  addCompetitorOpen: boolean
  /** list of the owner's own businesses added/active in this session */
  myBusinesses: Business[]
}

export const useStore = create<Store>(() => ({
  mode: 'connecting',
  wsConnected: false,
  loaded: false,
  backendOnline: false,

  our_menu: [], competitors: [], grid: null, threats: [], insights: [], signals: [], research: [],
  listening: false, last_scan_at: null,

  pendingChanges: [], mentions: [], flashing: {}, scanning: {},

  hover: null, prevHover: null, askTarget: null, askPending: null, answer: null,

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
  addBusinessOpen: false,
  addCompetitorOpen: false,
  myBusinesses: loadSavedBusinesses(),
}))

export const set = useStore.setState

/** Home: the dashboard as it first opens. Closes setup and dialogs, clears filters and answers. */
export function goHome() {
  useStore.setState({
    setupOpen: false, emailOpen: null, settingsOpen: false, addBusinessOpen: false, addCompetitorOpen: false,
    askTarget: null, answer: null, askPending: null, highlight: null,
    view: DEFAULT_VIEW, viewHistory: [],
  })
  document.querySelectorAll('[data-scroll-home]').forEach((el) => el.scrollTo({ top: 0, behavior: 'smooth' }))
}

/** Finds an existing price-request email draft for a competitor, or creates one so Email always opens immediately. */
export function openEmailForCompetitor(slug: string, name: string, missingProduct?: string) {
  const { contacts, business } = get()
  const isJoesBakery = /joe'?s\s+bakery/i.test(name) || slug === 'joes-bakery'
  const demoEmail = isJoesBakery ? 'hello@joesbakery.example' : null
  const existing = contacts.find((c) => c.competitor_slug === slug && c.status !== 'replied')
  if (existing) {
    if (demoEmail && !existing.to) {
      const updated: ContactOut = { ...existing, to: demoEmail, status: 'draft' }
      set((s) => ({ contacts: s.contacts.map((c) => (c.id === existing.id ? updated : c)), emailOpen: updated.id }))
      return
    }
    set({ emailOpen: existing.id })
    return
  }
  const nextId = contacts.reduce((max, c) => Math.max(max, c.id), 100) + 1
  const itemText = missingProduct ? `your current price for ${missingProduct}` : 'your current menu prices'
  const sender = business?.name ? `from ${business.name}` : ''
  const draft: ContactOut = {
    id: nextId,
    competitor_slug: slug,
    competitor_name: name,
    to: demoEmail,
    subject: `Quick question about ${missingProduct ? `${missingProduct} pricing` : 'menu prices'}`,
    body: `Hi ${name} team,\n\nI'm reaching out ${sender} to ask if you'd be open to sharing ${itemText} since I couldn't find them listed online.\n\nThank you very much,\n${business?.name || 'Local business owner'}`,
    status: demoEmail ? 'draft' : 'no_email',
    error: null,
    sent_at: null,
  }
  set((s) => ({ contacts: [draft, ...s.contacts], emailOpen: draft.id }))
}
export const get = useStore.getState

function mergeBusinessList(existing: Business[], next: Business | null | undefined): Business[] {
  if (!next) return existing
  const key = (b: Business) => `${b.name.trim().toLowerCase()}|${(b.address || '').trim().toLowerCase()}`
  const k = key(next)
  const hit = existing.find((b) => key(b) === k)
  if (hit) return existing.map((b) => (key(b) === k ? next : b))
  return [...existing, next]
}

export function sameBusiness(a: Business, b: Business | null | undefined): boolean {
  if (!b) return false
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
    && (a.address || '').trim().toLowerCase() === (b.address || '').trim().toLowerCase()
}

export function addMyBusiness(biz: Business) {
  set((s) => {
    const nextList = isDemoBusiness(biz) ? s.myBusinesses : mergeBusinessList(s.myBusinesses, biz)
    saveBusinesses(nextList)
    return {
      business: biz,
      myBusinesses: nextList,
      grid: s.grid
        ? {
            ...s.grid,
            columns: s.grid.columns.map((c) => (c.is_us ? { ...c, name: biz.name } : c)),
          }
        : s.grid,
    }
  })
}

export function removeMyBusiness(biz: Business): Business[] {
  let remaining: Business[] = []
  set((s) => {
    remaining = s.myBusinesses.filter((b) => !sameBusiness(b, biz))
    saveBusinesses(remaining)
    return { myBusinesses: remaining }
  })
  return remaining
}

export function clearWorkspace() {
  queryOwner = ''
  saveQueries([])
  set({
    our_menu: [],
    competitors: [],
    grid: null,
    threats: [],
    insights: [],
    signals: [],
    research: [],
    listening: false,
    last_scan_at: null,
    pendingChanges: [],
    mentions: [],
    flashing: {},
    scanning: {},
    business: null,
    setup: { running: false, steps: [], error: null },
    contacts: [],
    queries: [],
    answer: null,
    askPending: null,
    askTarget: null,
    highlight: null,
    setupOpen: false,
    addBusinessOpen: false,
    view: DEFAULT_VIEW,
    viewHistory: [],
  })
}

export function loadState(s: StateOut) {
  const owner = ownerOf(s.business)
  if (owner !== queryOwner || !get().loaded) {
    queryOwner = owner
    set({ queries: loadQueries(owner), answer: null })
  }
  set((prev) => {
    const products = s.grid?.products ?? []
    const nextProduct = products.length && !products.includes(prev.view.product) ? products[0] : prev.view.product
    const nextCompetitor = prev.view.competitor && (s.competitors ?? []).some((c) => c.slug === prev.view.competitor)
      ? prev.view.competitor
      : null
    return {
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
      myBusinesses: (() => {
        const nextList = s.business && !isDemoBusiness(s.business)
          ? mergeBusinessList(prev.myBusinesses, s.business)
          : prev.myBusinesses
        if (nextList !== prev.myBusinesses) saveBusinesses(nextList)
        return nextList
      })(),
      setup: s.setup ?? { running: false, steps: [], error: null },
      contacts: s.contacts ?? [],
      emailProvider: s.email_provider ?? null,
      emailFrom: s.email_from ?? null,
      view: nextProduct !== prev.view.product || nextCompetitor !== prev.view.competitor
        ? { ...prev.view, product: nextProduct, competitor: nextCompetitor }
        : prev.view,
      pendingChanges: [],
      mentions: [],
      loaded: true,
    }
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
