# SignalGrid contract (owner: Person 1)

The shared contract is **§C of SIGNALGRID-PLAN.md**. This file lists only the **additions and decisions** on top
of it. If this file and the plan disagree, this file wins. Ask Person 1 for changes (write them in `CHANGES_NEEDED.md`).

## 1. LLM = Google Gemini (not Anthropic)
- Env: `GEMINI_API_KEY`, `GEMINI_MODEL` (default `gemini-3.5-flash-lite`; new keys get 404 on `gemini-2.5-flash`), `LLM_TIMEOUT_SECONDS` (default 10; Gemini rejects deadlines under 10s).
- **Don't import an SDK yourself.** Use `backend/app/llm.py`:
  - `llm.generate(prompt, system=...) -> str | None`
  - `llm.generate_json(prompt, system=..., schema_hint='{"items":[...]}') -> dict | list | None`
  - `await llm.agenerate(...)` / `await llm.agenerate_json(...)`
  - Every call returns `None` on any failure (no key, timeout, bad JSON), so **always keep a template fallback**.
- Wherever the plan says "Claude" or `ANTHROPIC_*`, read it as "Gemini via `app.llm`".

## 2. Running it (Windows/Mac/Linux, `make` optional)
| | with make | without make |
|---|---|---|
| install | `make install` | `pip install -r backend/requirements.txt` and `cd web && npm install` |
| run all | `make dev` | `python scripts/dev.py` (or `python scripts/dev.py backend`) |
| reset demo | `make reset` | `python scripts/reset.py` |
| tests | `make test` | `cd backend && python -m pytest -q tests` |

Windows tip: if `pip install` fails with odd `ModuleNotFoundError`s inside a venv, the path is too long.
Put the venv somewhere short, e.g. `python -m venv %USERPROFILE%\.venvs\signalgrid`.

Copy `.env.example` to `.env` at the repo root (the backend and Vite both read it from there).
The web dev server proxies `/api` and `/ws` to :8000, so other laptops open `http://<demo-machine-LAN-IP>:5173`.

## 3. Shapes and decisions not spelled out in §C
- **Our column** in `PriceGrid` has `slug: "us"`, name "Priya's Café". In `/api/history`, `competitor=us` gives our line.
- `scan_finished.changes` is an **int** (the count).
- `SignalOut = {id, competitor_slug|null, competitor_name|null, type, headline, url, source, at, demo}`.
- Extra (harmless) fields: `InsightOut.created_at`, `ThreatOut.updated_at`.
- `ThreatOut.sparkline` comes from `Threat.history`. When you update a Threat, use `models.push_threat_score(t, score, reason)`.
- `GET /api/briefing` always returns `{text, sentences}`; the route fills in `sentences` if brain returns only text.
- **Serializers:** build every event payload with `app/schemas.py` (`change_out`, `insight_out`, `action_out`,
  `threat_out`, `build_grid`, `research_out`, `signal_out`) so REST and WS shapes always match.
- **Who emits what:** modules emit their own events. Routes only emit `voice_command` and `state_reset`.
  `main.py` hooks also emit:
  - `ui_action highlight {competitor, product}` on every **high** `change_detected`
  - `prices_updated` ~0.3s after a `scan_finished` with `changes > 0`
- **Sessions:** a route's session closes when the route returns. Background tasks use `with app.db.session_scope() as s:`.
- **Datetimes:** always `from app.models import utcnow` (timezone-aware UTC). `sqlmodel==0.0.50` (pinned)
  **rejects naive datetimes**, so `datetime.utcnow()` will crash on insert.
- **JSON columns:** reassign them (`snap.items = [...]`); in-place mutation isn't saved.

## 4. Extra WebSocket events
- `hello {clients}` is sent on connect. `heartbeat {at, clients}` is sent every 20s (ignore both).
- `state_reset {}` is sent after `POST /api/reset`. **Frontend: refetch `GET /api/state`.**
- `toast {text}` (optional, debug).

## 5. HoverContext `element_id` convention (Persons 5 and 6)
`cell:<slug>:<product>` · `point:<slug>:<product>:<date>` · `marker:signal:<id>` · `threat:<slug>` · `alert:<insight_id>` · `research:<id>`
`answer.anchor` echoes this id, so the bubble can find its element with `document.querySelector('[data-hover-id="<id>"]')`.

## 6. Demo sites (Person 2)
- `demo-sites/app.py` exposes a FastAPI `app` on :8200 (that's what `scripts/dev.py` runs).
- Base menus **must match** `shared/fixtures/demo_menus.json`. The seed uses those numbers as each site's baseline snapshot.
- Expose `POST /api/reset` (back to base menus). The backend's `/api/reset` calls it best-effort.

## 7. VoiceOS (Person 4)
- Send `X-Source: voiceos` + `Authorization: Bearer <API_TOKEN>`. Optionally send `X-Tool: <tool>` so the toast shows the exact tool name
  (otherwise it's inferred from the path: `/ask`→ask, `/ui`→show, `/mentions`→research, `/listen`→listen,
  `/briefing`→briefing, `/actions/select`→respond, `/approve`, `/deny`, `/competitors`→watch).

## 8. Debug endpoints (not in §C; safe to use)
- `GET /api/events/recent?limit=50&type=` returns the last events sent on /ws
- `POST /api/debug/emit {type, payload}` (auth) pushes any event to all dashboards. Great for UI work.
- `GET /api/debug/hover` shows the current and previous hover context
- `http://localhost:8000/docs` is the Swagger UI for everything

## 9. Fixtures (`shared/fixtures/`)
`demo_menus.json` (source of truth) · `state.json` · `events.jsonl` (main scenario, every event type) ·
`ask.json` · `research_card.json` · `briefing.json` · `insight.json` · `ui_action.json`.
Regenerate them with `node scripts/gen_fixtures.mjs`. Others may **add** files here (e.g. Person 6's `seed_content.json`).

## 10. Tunnel. **Today we use the quick tunnel.**
On the demo machine, with the backend running, keep this open in its own terminal all day:
```
python scripts/tunnel.py          # or: make tunnel
```
It prints the public URL in a banner, saves it to `.tunnel-url`, and restarts cloudflared if it dies.
**A restart means a NEW URL**, so give the new one to Person 4 (VoiceOS `API_URL` field). The backend already allows
`*.trycloudflare.com` for CORS, so nothing else needs changing. Use a random `API_TOKEN` in `.env` once it's public.

### Later: named tunnel (stable URL; needs a domain that's Active on Cloudflare)
```
cloudflared tunnel login
cloudflared tunnel create signalgrid
cloudflared tunnel route dns signalgrid signalgrid.<domain>
cloudflared tunnel route dns signalgrid signalgrid-mcp.<domain>     # only if Person 4 uses remote-mcp
```
`~/.cloudflared/config.yml`:
```
tunnel: signalgrid
credentials-file: ~/.cloudflared/<tunnel-id>.json
ingress:
  - hostname: signalgrid.<domain>
    service: http://localhost:8000
  - hostname: signalgrid-mcp.<domain>
    service: http://localhost:8100
  - service: http_status:404
```
Run `cloudflared tunnel run signalgrid` and set `PUBLIC_BACKEND_URL=https://signalgrid.<domain>`.
No domain? Use `cloudflared tunnel --url http://localhost:8000` (a quick tunnel). Its URL changes on every restart, so update the VoiceOS setup field each time.
