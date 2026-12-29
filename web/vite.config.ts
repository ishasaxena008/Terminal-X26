import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'

// The browser always talks to same-origin /api and /ws; Vite proxies them to the backend.
// That way laptops on the LAN can open http://<presenter-ip>:5173 with no CORS or localhost issues.
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, '..', ''), ...loadEnv(mode, '.', '') }
  const backend = env.BACKEND_URL || 'http://localhost:8000'
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      // allow importing ../shared/fixtures (Person 1) when it exists
      fs: { allow: ['..'] },
      proxy: {
        '/api': { target: backend, changeOrigin: true },
        '/ws': { target: backend.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
      },
    },
  }
})
