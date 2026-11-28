# SignalGrid web (Person 5)

```bash
cd web && npm install && npm run dev    # http://localhost:5173 (also on the LAN IP)
```

- `/api` and `/ws` go through the Vite proxy to `BACKEND_URL` (default `http://localhost:8000`, read from the repo-root `.env` or `web/.env.local`). Other laptops should open `http://<presenter-ip>:5173`.
- If the backend is down, the app runs in **mock mode** on fixtures and switches to live automatically. Force it with `?mock=1`.
- **Ctrl+Shift+D** opens the debug panel (ask, UI commands, mentions, approve/deny, force scan, reset, listen). It's the fallback if voice fails.
- UI kit, data layer and hooks: `src/lib/ui/README.md`. Slots for Person 6: `src/app/README.md`.
