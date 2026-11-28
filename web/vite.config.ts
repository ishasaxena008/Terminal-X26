import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// /api and /ws are proxied to the backend, so any laptop on the LAN can open http://<demo-machine-ip>:5173
const backend = process.env.BACKEND_URL || "http://localhost:8000";

export default defineConfig({
  plugins: [react()],
  envDir: "..",
  server: {
    host: true,
    port: 5173,
    proxy: {
      "/api": { target: backend, changeOrigin: true },
      "/ws": { target: backend.replace(/^http/, "ws"), ws: true },
    },
  },
});
