import { LayoutGroup, motion } from 'framer-motion'
import { AlertFeed } from '@/features/alerts/AlertFeed'
import { AskLayer } from '@/features/ask/AskLayer'
import { PriceGrid } from '@/features/grid/PriceGrid'
import { ThreatStrip } from '@/features/grid/ThreatStrip'
import { useLiveConnection } from '@/lib/ws'
import { Toaster } from '@/lib/ui'
import { useStore } from '@/state/store'
import { DebugPanel } from './DebugPanel'
import { OfflineBanner } from './OfflineBanner'
import { Timeline } from './slots'
import { TopBar } from './TopBar'

const spring = { type: 'spring' as const, stiffness: 260, damping: 32 }

export default function App() {
  useLiveConnection()
  const fullscreen = useStore((s) => s.view.fullscreen)

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <TopBar />
      <OfflineBanner />
      <LayoutGroup>
        <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(380px,30%)] grid-rows-[auto_minmax(0,1fr)] gap-4 p-4">
          <motion.div layout transition={spring} className="col-span-2">
            <ThreatStrip />
          </motion.div>

          <div className="relative flex min-h-0 flex-col gap-4">
            {fullscreen !== 'timeline' && (
              <motion.div layout transition={spring} className="flex min-h-0 flex-[1.6] flex-col">
                <PriceGrid className="flex-1" />
              </motion.div>
            )}
            {fullscreen !== 'grid' && (
              <motion.div layout transition={spring} className="flex min-h-0 flex-1 flex-col">
                <Timeline className="flex-1" />
              </motion.div>
            )}
          </div>

          <motion.div layout transition={spring} className="flex min-h-0 flex-col">
            <AlertFeed className="flex-1" />
          </motion.div>
        </main>
      </LayoutGroup>
      <AskLayer />
      <Toaster />
      <DebugPanel />
    </div>
  )
}
