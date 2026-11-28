// All requests are same-origin; vite.config.ts proxies /api and /ws to BACKEND_URL.
const env = import.meta.env

export const API_BASE: string = env.VITE_API_BASE || '/api'
export const WS_URL: string =
  env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
export const API_TOKEN: string = env.VITE_API_TOKEN || 'devtoken'
/** 'auto' | '1' | '0' — see web/.env.example. `?mock=1` in the URL also forces it. */
export const MOCK_SETTING: string =
  new URLSearchParams(location.search).get('mock') ?? (env.VITE_MOCK || 'auto')
