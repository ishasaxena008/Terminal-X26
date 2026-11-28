// Slots for Person 6's components. If web/src/features/listen/index.ts(x) or
// web/src/features/timeline/index.ts(x) exist and export the names below, they're used;
// otherwise the fallbacks in app/fallbacks.tsx render. See web/src/app/README.md.
import type { ComponentType } from 'react'
import type { ResearchCard } from '@/lib/types'
import { FallbackListeningPill, FallbackResearchCard, FallbackTimeline } from './fallbacks'

type Mod = Record<string, unknown>
const listenMods = import.meta.glob('../features/listen/index.{ts,tsx}', { eager: true }) as Record<string, Mod>
const timelineMods = import.meta.glob('../features/timeline/index.{ts,tsx}', { eager: true }) as Record<string, Mod>
const listen: Mod = Object.values(listenMods)[0] ?? {}
const timeline: Mod = Object.values(timelineMods)[0] ?? {}

export const ListeningPill = (listen.ListeningPill as ComponentType) ?? FallbackListeningPill
export const ResearchCardView = (listen.ResearchCard as ComponentType<{ card: ResearchCard }>) ?? FallbackResearchCard
export const Timeline = (timeline.Timeline as ComponentType<{ className?: string }>) ?? FallbackTimeline
