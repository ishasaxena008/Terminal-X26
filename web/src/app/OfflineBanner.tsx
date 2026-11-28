import { useStore } from '@/state/store'

export function OfflineBanner() {
  const mode = useStore((s) => s.mode)
  const online = useStore((s) => s.backendOnline)
  const ws = useStore((s) => s.wsConnected)
  if (mode === 'connecting') return null
  if (mode === 'mock') {
    return (
      <div className="border-b border-amber/30 bg-amber/10 px-6 py-1.5 text-sm text-amber">
        Backend offline: showing demo fixtures. It will switch to live data automatically. Press <kbd className="rounded bg-black/30 px-1">Ctrl</kbd>+<kbd className="rounded bg-black/30 px-1">Shift</kbd>+<kbd className="rounded bg-black/30 px-1">D</kbd> to drive the demo.
      </div>
    )
  }
  if (!online || !ws) {
    return (
      <div className="border-b border-danger/30 bg-danger/10 px-6 py-1.5 text-sm text-danger">
        {online ? 'Live updates disconnected. Reconnecting…' : 'Backend offline. Retrying…'}
      </div>
    )
  }
  return null
}
