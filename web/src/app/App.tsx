import { LayoutGroup, motion, MotionConfig } from 'framer-motion'
import { AskLayer } from '@/features/ask/AskLayer'
import { PushToAsk } from '@/features/ask/PushToAsk'
import { PriceGrid } from '@/features/grid/PriceGrid'
import { ThreatStrip } from '@/features/grid/ThreatStrip'
import { Timeline } from '@/features/grid/Timeline'
import { InsightPanel } from '@/features/insights/InsightPanel'
import { Setup } from '@/features/setup/Setup'
import { EmailDialog } from '@/features/contact/EmailDialog'
import { EmailSettings } from '@/features/contact/EmailSettings'
import { useLiveConnection } from '@/lib/ws'
import { Toaster } from '@/lib/ui'
import { useStore } from '@/state/store'
import { DebugPanel } from './DebugPanel'
import { OfflineBanner } from './OfflineBanner'
import { TopBar } from './TopBar'
import { useTab } from './tabs'
import { CompetitorsPage } from '@/features/competitors/CompetitorsPage'
import { ResearchPage } from '@/features/competitors/ResearchPage'
import { AddBusinessDialog } from '@/features/competitors/AddBusinessDialog'
import { AddCompetitorDialog } from '@/features/competitors/AddCompetitorDialog'
import { AboutPage } from '@/features/about/AboutPage'

const layout = { duration: 0.3, ease: [0.2, 0, 0, 1] as const }

export default function App() {
  useLiveConnection()
  const fullscreen = useStore((s) => s.view.fullscreen)
  const hasData = useStore((s) => (s.grid?.products.length ?? 0) > 0)
  const tab = useTab((s) => s.tab)
  const needsSetup = useStore(
    (s) => s.loaded && (s.setupOpen || (tab !== 'about' && s.mode === 'live' && !s.business)),
  )
  const isAbout = tab === 'about' && !needsSetup

  return (
    <MotionConfig reducedMotion="user">
      <div className={isAbout ? 'flex min-h-screen flex-col bg-bg' : 'flex h-screen flex-col overflow-hidden bg-bg'}>
        <TopBar />
        {!isAbout && <OfflineBanner />}
        {needsSetup ? <Setup /> : tab === 'about' ? <AboutPage /> : tab === 'competitors' ? <CompetitorsPage /> : tab === 'research' ? <ResearchPage /> : (
          <LayoutGroup>
            <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(360px,34%)] gap-3 p-3 2xl:grid-cols-[minmax(0,1fr)_minmax(420px,30%)]">
              <div className="flex min-h-0 flex-col gap-3">
                <ThreatStrip />
                {fullscreen !== 'timeline' && (
                  <motion.div layout="position" transition={layout} className="flex min-h-0 flex-[1.5] flex-col">
                    <PriceGrid className="flex-1" />
                  </motion.div>
                )}
                {fullscreen !== 'grid' && hasData && (
                  <motion.div layout="position" transition={layout} className="flex min-h-[220px] flex-1 flex-col">
                    <Timeline className="flex-1" />
                  </motion.div>
                )}
              </div>
              <InsightPanel className="min-h-0" />
            </main>
          </LayoutGroup>
        )}
        {!isAbout && <AskLayer />}
        {!isAbout && <PushToAsk />}
        <AddBusinessDialog />
        <AddCompetitorDialog />
        <EmailDialog />
        <EmailSettings />
        <Toaster />
        <DebugPanel />
      </div>
    </MotionConfig>
  )
}
