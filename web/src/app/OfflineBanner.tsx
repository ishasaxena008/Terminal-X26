import { useStore } from '@/state/store'

/** Live data only: when the backend isn't reachable, say so plainly and how to start it. */
export function OfflineBanner() {
  const mode = useStore((s) => s.mode)
  const online = useStore((s) => s.backendOnline)
  const ws = useStore((s) => s.wsConnected)
  const loaded = useStore((s) => s.loaded)
  if (mode === 'connecting' || mode === 'mock') return null
  if (!online) {
    return (
      <div className="border-b border-danger/20 bg-danger-soft px-5 py-2 text-[0.88rem] text-danger" role="status">
        {loaded ? 'Lost the connection to the SignalGrid server. Retrying…' : (
          <>Can’t reach the SignalGrid server. Start it with <code className="rounded bg-panel px-1.5 py-0.5 font-mono text-[0.8rem] text-ink">make dev</code> and this page connects on its own.</>
        )}
      </div>
    )
  }
  if (!ws) return <div className="border-b border-line bg-panel-2 px-5 py-1.5 text-[0.85rem] text-ink-2" role="status">Live updates paused. Reconnecting…</div>
  return null
}
