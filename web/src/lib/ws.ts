// Connection manager: decides live vs mock, loads /api/state, keeps /ws open with auto-reconnect.
import { useEffect } from 'react'
import { applyEvent, setStateResetHandler } from '@/state/applyEvent'
import { get, loadState, set, toast } from '@/state/store'
import { api } from './api'
import { MOCK_SETTING, WS_URL } from './config'
import { setMockEmitter } from './mock/backend'
import type { LiveEvent } from './types'

let ws: WebSocket | null = null
let retry = 0
let retryTimer: ReturnType<typeof setTimeout> | undefined
let healthTimer: ReturnType<typeof setInterval> | undefined
let started = false

const listeners = new Set<(e: LiveEvent) => void>()
/** Subscribe to every live event (Person 6 can use this for listen/timeline). Returns unsubscribe. */
export function onEvent(fn: (e: LiveEvent) => void) { listeners.add(fn); return () => listeners.delete(fn) }

function dispatch(e: LiveEvent) {
  try { applyEvent(e) } catch (err) { console.error('applyEvent failed', e, err) }
  listeners.forEach((fn) => fn(e))
}
setMockEmitter(dispatch)
setStateResetHandler(() => { reloadState().catch(() => {}) })

export async function reloadState() {
  loadState(await api.state())
}

function connectWs() {
  clearTimeout(retryTimer)
  if (get().mode !== 'live') return
  try { ws?.close() } catch { /* ignore */ }
  const sock = new WebSocket(WS_URL)
  ws = sock
  sock.onopen = () => {
    retry = 0
    set({ wsConnected: true })
    reloadState().catch(() => {}) // catch up on anything missed while disconnected
  }
  sock.onmessage = (m) => {
    try {
      const e = JSON.parse(m.data) as LiveEvent
      if (e && typeof e.type === 'string') dispatch(e)
    } catch { /* ignore non-JSON */ }
  }
  sock.onclose = () => {
    if (ws !== sock) return
    set({ wsConnected: false })
    retry++
    retryTimer = setTimeout(connectWs, Math.min(8000, 500 * 2 ** Math.min(retry, 4)))
  }
  sock.onerror = () => sock.close()
}

async function goLive() {
  set({ mode: 'live', backendOnline: true })
  await reloadState()
  connectWs()
}

async function goMock() {
  set({ mode: 'mock', backendOnline: false, wsConnected: false })
  try { ws?.close() } catch { /* ignore */ }
  ws = null
  await reloadState()
}

async function start() {
  if (MOCK_SETTING === '1') return goMock()
  try {
    await api.health()
    await goLive()
  } catch {
    if (MOCK_SETTING === '0') {
      set({ mode: 'live', backendOnline: false })
      connectWs()
    } else {
      await goMock()
    }
  }
  // keep checking: switch mock → live as soon as the backend appears; flag offline in live mode
  healthTimer = setInterval(async () => {
    try {
      await api.health(2000)
      if (get().mode === 'mock' && MOCK_SETTING !== '1') {
        toast('Backend is up: switched to live data', 'success')
        await goLive()
      } else if (get().mode === 'live' && (!get().backendOnline || !get().loaded)) {
        await goLive() // backend came up (or back): load everything now
      } else set({ backendOnline: true })
    } catch {
      if (get().mode === 'live') set({ backendOnline: false })
    }
  }, 5000)
}

/** Mount once at the app root. */
export function useLiveConnection() {
  useEffect(() => {
    if (started) return
    started = true
    start()
    return () => { /* app-lifetime connection; kept across StrictMode remounts */ void healthTimer }
  }, [])
}

/** Replays Person 1's events.jsonl (or the built-in main scenario) through the reducer. */
export async function replayDemoEvents() {
  await api.scan('daily-grind')
}
