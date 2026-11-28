// All requests are same-origin; vite.config.ts proxies /api and /ws to BACKEND_URL.
const env = import.meta.env

export const API_BASE: string = env.VITE_API_BASE || '/api'
export const WS_URL: string =
  env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
export const API_TOKEN: string = env.VITE_API_TOKEN || 'devtoken'
/** '0' (default): live backend only, never fake data. '1' or `?mock=1`: offline fixtures for UI work.
 *  'auto': fixtures until the backend answers. */
export const MOCK_SETTING: string =
  new URLSearchParams(location.search).get('mock') ?? (env.VITE_MOCK || '0')
