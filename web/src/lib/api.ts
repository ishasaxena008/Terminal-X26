// Typed client for every §C.6 endpoint. In mock mode the same calls are answered by lib/mock/backend.ts.
import { get } from '@/state/store'
import { API_BASE, API_TOKEN } from './config'
import { mock } from './mock/backend'
import type {
  ActionOut, AnswerOut, ContactOut, EmailAccountOut, ChangeOut, Competitor, HistorySeries, HoverContext, InsightOut, PriceGrid,
  QueryOut, ResearchCard, Signal, StateOut, ThreatBreakdown, ThreatOut, UiAction,
} from './types'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

async function req<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, timeoutMs = 10000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      signal: ctrl.signal,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { Authorization: `Bearer ${API_TOKEN}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : method === 'POST' ? '{}' : undefined,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      let msg = text || res.statusText
      try { const d = JSON.parse(text)?.detail; if (d) msg = typeof d === 'string' ? d : JSON.stringify(d) } catch { /* not JSON */ }
      throw new ApiError(res.status, msg)
    }
    return (await res.json()) as T
  } finally {
    clearTimeout(t)
  }
}

const isMock = () => get().mode === 'mock'
const qs = (o: Record<string, string | number | undefined>) => {
  const p = new URLSearchParams()
  Object.entries(o).forEach(([k, v]) => v !== undefined && v !== '' && p.set(k, String(v)))
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const api = {
  /** Always hits the real backend (used to detect whether it is up). */
  health: (timeoutMs = 2500) => req<{ ok: boolean }>('GET', '/health', undefined, timeoutMs),

  state: () => (isMock() ? mock.state() : req<StateOut>('GET', '/state')),
  competitors: () => (isMock() ? mock.competitors() : req<Competitor[]>('GET', '/competitors')),
  addCompetitor: (body: { name: string; url?: string; phone?: string; distance_m?: number | null; prices?: { product: string; price: number }[]; fill_sample?: boolean }) =>
    isMock() ? mock.addCompetitor(body) : req<Competitor>('POST', '/competitors', body),
  scan: (slug: string) =>
    isMock() ? mock.scan(slug) : req<{ changes: ChangeOut[] }>('POST', `/scan/${encodeURIComponent(slug)}`, undefined, 22000),
  prices: (product?: string) =>
    isMock() ? mock.state().then((s) => s.grid) : req<PriceGrid>('GET', `/prices${qs({ product })}`),
  history: (q: { competitor?: string; product?: string; days?: number } = {}) =>
    isMock() ? mock.history(q) : req<HistorySeries[]>('GET', `/history${qs({ competitor: q.competitor, product: q.product, days: q.days ?? 30 })}`),
  changes: () => (isMock() ? mock.state().then((s) => s.insights.map((i) => i.change)) : req<ChangeOut[]>('GET', '/changes')),
  signals: () => (isMock() ? mock.state().then((s) => s.signals) : req<Signal[]>('GET', '/signals')),
  threatBreakdown: (slug: string) =>
    isMock() ? mock.threatBreakdown(slug) : req<ThreatBreakdown>('GET', `/threats/${encodeURIComponent(slug)}/breakdown`),
  threats: () => (isMock() ? mock.state().then((s) => s.threats) : req<ThreatOut[]>('GET', '/threats')),
  insights: () => (isMock() ? mock.state().then((s) => s.insights) : req<InsightOut[]>('GET', '/insights')),

  select: (body: { action_id?: number; option_text?: string }) =>
    isMock() ? mock.select(body) : req<ActionOut>('POST', '/actions/select', body),
  approve: (action_id?: number) =>
    isMock() ? mock.approve({ action_id }) : req<ActionOut>('POST', '/approve', action_id != null ? { action_id } : {}),
  deny: (action_id?: number) =>
    isMock() ? mock.deny({ action_id }) : req<ActionOut>('POST', '/deny', action_id != null ? { action_id } : {}),

  context: (ctx: HoverContext) => (isMock() ? mock.context() : req<{ ok: boolean }>('POST', '/context', ctx, 3000)),
  ask: (question: string, target?: HoverContext | null) =>
    isMock()
      ? mock.ask({ question, target })
      : req<AnswerOut>('POST', '/ask', target ? { question, context: target } : { question }, 15000),
  /** Set up from the owner's website (and/or name + address + category). Progress arrives as `setup_progress` events. */
  setup: (body: { website?: string; name?: string; address?: string; category?: string }) =>
    isMock() ? mock.setup(body) : req<{ ok: boolean }>('POST', '/setup', body),
  setupCancel: () =>
    isMock() ? mock.setupCancel() : req<{ stopped: boolean }>('POST', '/setup/cancel'),
  /** Send a reviewed price-request email (never automatic). */
  contactSend: (id: number, body: { to: string; subject: string; body: string }) => req<ContactOut>('POST', `/contacts/${id}/send`, body, 30000),
  /** Paste the competitor's reply; the prices in it go into the grid. */
  contactReply: (id: number, text: string) => req<{ items: { product: string; price: number }[] }>('POST', `/contacts/${id}/reply`, { text }, 30000),
  emailAccount: () => (isMock() ? mock.emailAccount() : req<EmailAccountOut>('GET', '/email-account')),
  /** Checks the login works (sends nothing), then saves it. */
  emailAccountSave: (body: { email: string; password: string; provider?: 'smtp' | 'brevo'; display_name?: string; smtp_host?: string; smtp_port?: number }) =>
    isMock()
      ? Promise.reject(new ApiError(501, 'Saving an email account requires the live backend.'))
      : req<EmailAccountOut>('POST', '/email-account', body, 30000),
  emailAccountTest: () =>
    isMock()
      ? Promise.reject(new ApiError(501, 'Sending a test email requires the live backend.'))
      : req<{ ok: boolean; to: string }>('POST', '/email-account/test', undefined, 30000),
  emailAccountDelete: () =>
    isMock()
      ? Promise.reject(new ApiError(501, 'Removing an email account requires the live backend.'))
      : req<{ ok: boolean }>('DELETE', '/email-account'),
  emailAccountGuess: (email: string) =>
    isMock()
      ? mock.emailAccountGuess()
      : req<{ smtp_host: string | null; smtp_port: number | null; help_url: string | null }>('GET', `/email-account/guess?email=${encodeURIComponent(email)}`),
  /** Type-anything: a website to track, our prices, "research X", or a question. */
  query: (text: string) => (isMock() ? mock.query(text) : req<QueryOut>('POST', '/query', { text }, 60000)),
  ui: (command: string) => (isMock() ? mock.ui({ command }) : req<UiAction>('POST', '/ui', { command })),
  mentions: (text: string, source: 'listen' | 'dictation' | 'debug') =>
    isMock() ? mock.mentions({ text, source }) : req<{ entities: string[] }>('POST', '/mentions', { text, source }),
  research: () => (isMock() ? mock.research() : req<ResearchCard[]>('GET', '/research')),
  listen: (on: boolean) => (isMock() ? mock.listen({ on }) : req<{ on: boolean }>('POST', '/listen', { on })),
  briefing: () => (isMock() ? mock.briefing() : req<{ text: string; sentences: string[] }>('GET', '/briefing')),
  loadDemo: () => (isMock() ? mock.reset() : req<{ ok: boolean }>('POST', '/demo')),
  deleteBusiness: () => (isMock() ? mock.deleteBusiness() : req<{ ok: boolean }>('DELETE', '/business')),
  reset: () => (isMock() ? mock.reset() : req<{ ok: boolean }>('POST', '/reset')),
}
