// Prefer Person 1's shared/fixtures when present; fall back to the local stand-ins in data.ts.
import type { AnswerOut, LiveEvent, ResearchCard, StateOut } from '@/lib/types'
import { initialState, pilotResearch } from './data'

const json = import.meta.glob('../../../../shared/fixtures/*.json', { eager: true, import: 'default' }) as Record<string, unknown>
const raw = import.meta.glob('../../../../shared/fixtures/*.jsonl', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>

const pick = <T,>(name: string): T | undefined => {
  const k = Object.keys(json).find((p) => p.endsWith(`/${name}`))
  return k ? (json[k] as T) : undefined
}

export const sharedFixturesFound = Object.keys(json).length > 0

export function fixtureState(): StateOut {
  const s = pick<StateOut>('state.json')
  return s ? structuredClone(s) : initialState()
}
export const fixtureAsk = (): AnswerOut | undefined => pick<AnswerOut>('ask.json')
export const fixtureResearch = (): ResearchCard => pick<ResearchCard>('research_card.json') ?? pilotResearch()
export const fixtureBriefing = (): { text: string; sentences: string[] } | undefined => pick('briefing.json')

/** events.jsonl from shared/fixtures, if present (one `{type, payload}` per line). */
export function fixtureEvents(): LiveEvent[] {
  const k = Object.keys(raw).find((p) => p.endsWith('/events.jsonl'))
  if (!k) return []
  return raw[k].split('\n').map((l) => l.trim()).filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l) as LiveEvent] } catch { return [] }
  })
}
