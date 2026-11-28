# SignalGrid: Team Build File (v2, local-business version, one file for all 6 people)

## 👋 Instructions for the AI coding agent reading this

All six people on the team share this one file. Each person pastes it into their own agent and says which person they are, e.g. **"I am Person 3."**

1. **If your human hasn't said which person they are, ask "Which person are you (1–6)?" and do nothing else until they answer.**
2. Build **only** that person's part (§B). Read the whole file so you know what everyone else is building, and connect to their work only through the shared contract (§C).
3. **Only edit the files and folders your role owns.** Other agents are editing the rest of the repo at the same time.
4. Start by restating your role and plan in 10 lines or fewer, then build.
5. **This file replaces any earlier SignalGrid spec.** If your human pastes an older one (Acme/Beta SaaS pricing, battlecards, deals), ignore it.

**Context:** a one-day hackathon (Terminal X26, Toronto). Deliverables: a **1-minute video submission** and, if we're selected, a **live 5-minute demo at 4:00pm**. Judged "on what runs". Six people, six agents, one git repo. **Working beats ambitious.** Every LLM call needs a template fallback, so the demo still runs if an API key or the network fails.

---

## A. Team roster at a glance

| Person | Role | Owns | Branch | First deliverable |
|---|---|---|---|---|
| **1** | Lead & Core Backend | `backend/app/` core (main, db, models, schemas, events, routes, seed, state), `shared/fixtures/`, `docker-compose.yml`, `.env.example`, `Makefile`, `CONTRACT.md` | `main` → `agent-1-core` | Skeleton + stubs + fixtures on `main` by **12:15** |
| **2** | Demo sites, Scraping & Change Detection | `demo-sites/`, `backend/app/engine/` | `agent-2-engine` | Two café demo sites up by 12:30; detects a price change by 13:00 |
| **3** | The Brain (Claude): insights, actions, ask, UI commands, threat, briefing | `backend/app/brain/` | `agent-3-brain` | Change → alert + 3 actions; `/ask` answers about hovered data by 13:30 |
| **4** | VoiceOS Integration ⚠️ | `voiceos/` | `agent-4-voiceos` | One voice command reaches the backend and shows a card by **12:30** |
| **5** | Frontend A: shell, grid, alerts, approval, point-and-ask, voice UI | `web/src/app`, `lib`, `state`, `features/grid`, `features/alerts`, `features/ask`, web config | `agent-5-web` | UI kit + API/WS hooks + hover hook published by 12:45 |
| **6** | Listening → Research (backend + UI) + timeline chart + **video & README** | `backend/app/listen/`, `web/src/features/listen`, `web/src/features/timeline`, `README.md`, `video/` | `agent-6-listen` | "Say a café name → research card" works by 13:45; video recorded by 15:30 |

**Dependencies:** everyone waits on Person 1's skeleton (until 12:15) → Person 3 builds on Person 2's changes → Person 4 needs Person 1's API and the tunnel → Persons 5 and 6 build on Person 5's UI kit. Until each real piece lands, **use `shared/fixtures/`**. Never block on anyone.

**Schedule (today):**
- 11:55 everyone reads this file
- **12:15** skeleton on `main`
- **12:45** merge #1
- **13:45** merge #2 (demo steps 1–4 work)
- **14:30** merge #3 + **feature freeze**
- 14:30–15:15 **record the 1-min video**
- 15:15–15:50 rehearse the live demo 3× and record a backup run
- **16:00** demo

**Ground rules:**
- Only edit your own paths.
- Contract changes go through Person 1: write them in `CHANGES_NEEDED.md`.
- Commit small and often. Rebase on `main` before merging.
- At each checkpoint, write 3 lines in `STATUS-person<N>.md`: done / next / blocked.
- Never commit `.env` or keys.
- **Python dependencies:** only Person 1 edits `requirements.txt`. Use the standard library where you can (`difflib` for fuzzy matching). If you truly need a package, ask Person 1.
- **One machine runs everything** (backend, web, demo sites, VoiceOS server) during the demo and the video. Other laptops connect to it over the LAN IP or the tunnel. Never point them at `localhost`.

---

## B. Role instructions

### Person 1: Lead + Core Backend (FastAPI, DB, REST, WebSocket hub, seed, tunnel, merging)

**You own:** `CONTRACT.md`, `docker-compose.yml`, `.env.example`, `Makefile`, `shared/fixtures/`, `backend/requirements.txt`, `backend/app/main.py`, `db.py`, `models.py`, `schemas.py`, `events.py`, `state.py` (in-memory hover context), `routes/`, `seed.py`, and `backend/tests/test_api.py`. You also own the first stubs of `engine/`, `brain/` and `listen/`, which Persons 2, 3 and 6 take over after your first push.
**Branch:** `main` for the skeleton, then `agent-1-core`.

**Tasks, in order:**
1. **Skeleton (push to `main` by 12:15, before anything else).** Create the folder layout in §C.3:
   - `backend/requirements.txt`: fastapi, uvicorn[standard], sqlmodel, httpx, beautifulsoup4, python-dotenv, pydantic>=2, anthropic, pytest. Playwright is optional and added later.
   - `web/`: Vite React + TS + Tailwind + framer-motion + zustand.
   - Empty `voiceos/`, `demo-sites/` and `video/` folders, each with a README naming its owner.
   - `.env.example` (§C.4).
   - `Makefile` with `dev` (runs backend, web and demo-sites together), `seed`, `test` and `reset`.
   - Leave Docker until after 13:45. `make dev` is the priority.
2. **Fixtures (same push):** `shared/fixtures/state.json` (a full `StateOut`, §C.6), `ask.json`, `research_card.json`, `briefing.json`, and `events.jsonl` (a sample of every WS event type in §C.7). Use the demo story in §C.9.
3. **Stubs (same push):** `engine/__init__.py`, `brain/__init__.py` and `listen/__init__.py` containing every signature from §C.8. Each returns fixture data and has a docstring saying "Person N owns this".
4. **Models + DB** (§C.5): SQLModel on SQLite at `backend/data/signalgrid.db`.
5. **All REST routes** (§C.6) as thin wrappers over the engine, brain and listen functions:
   - Bearer `API_TOKEN` on writes.
   - CORS for localhost:5173 and the LAN IP.
   - `POST /api/context` stores the latest two hover contexts in `state.py`.
   - Every request with the header `X-Source: voiceos` also emits `voice_command` (`{tool, text, at}`) so the dashboard shows a toast.
6. **WebSocket hub** (`events.py`): `/ws` broadcasts to all clients. `emit(type, payload)` must work from both sync and async code. Send a heartbeat every 20s.
7. **Seed** (`make seed`) and **`POST /api/reset`**, which wipes the DB and re-seeds it:
   - Our menu.
   - 4 competitors (§C.9) with 4 weeks of price history, so the timeline looks lived-in.
   - The seeded DEMO signals from §C.9.
   - Threat scores, computed by calling `brain.recompute_threats`.
   - If Person 6 or Person 2 add a richer `shared/fixtures/seed_content.json`, load it.
8. **Startup:** create tables, seed if the DB is empty, start `engine.start_watcher`.
9. **Auto-focus on detected changes:** when the engine reports a **high**-severity change, emit `ui_action {action:"highlight", params:{competitor, product}}` so the dashboard jumps to it with no voice command needed.
10. **Tunnel:** set up a **named** cloudflared tunnel (quick-tunnel URLs change on every restart and would break the VoiceOS manifest) for :8000, plus :8100 if Person 4 uses remote-mcp. Write the steps in the README section you hand to Person 6.
11. **Merging (from 12:45 on):** pull every branch, run `make dev`, fix integration problems in your own files, and tell owners about problems in theirs. Keep `main` runnable at all times.

**Definition of done:** `make dev` starts everything; every §C.6 endpoint returns contract-shaped JSON; WS events reach the browser; `make reset` gives a clean demo state in under 5s; `pytest backend/tests/test_api.py` passes.

---

### Person 2: Demo Sites + Scraping, Extraction & Change Detection

**You own:** `demo-sites/**`, `backend/app/engine/**`, `backend/tests/test_engine*.py`.
**Branch:** `agent-2-engine`

**Tasks, in order:**
1. **Demo sites first (port 8200, done by 12:30).** Build a tiny FastAPI app serving two realistic café menu pages:
   - **Bean There Café** at `/bean-there` and **Daily Grind** at `/daily-grind`, 8 menu items each (§C.9).
   - Each page has a hero, a menu, a "fees & policies" section, and a footer reading **"DEMO SITE: not a real business"**.
   - Every item carries `data-product`, `data-price`, `data-size-oz`. Fees use `data-fee`; policies use `data-policy`.
   - Data lives in `demo-sites/data/*.json`. Send no-cache headers.
   - **`/admin` page:** a clean control panel to edit any price, size or fee, with one-click **scenario buttons**:
     - "Daily Grind cuts latte to $3.95 + adds $0.50 oat-milk fee" (the main demo scenario)
     - "Bean There shrinks muffin 4oz→3oz, same price" (shrinkflation)
     - "Reset sites"
   - Also provide `demo-sites/scripts/change_price.py` that does the same from the command line.
2. **`fetch_page(url)`:**
   - Demo-site and localhost URLs go straight to `httpx` (Nimble can't reach them).
   - Real URLs try the **Nimble** API first when `USE_NIMBLE=true` and a key is set. Read https://docs.nimbleway.com/ and don't guess the API.
   - Fallbacks: `httpx` (8s timeout), then Playwright if it's installed.
   - Return `{text, html, source, ms}`.
3. **`extract_items(text, html)`:**
   - First use the `data-*` attributes. That's the path the demo relies on.
   - Otherwise use a heuristic (price regex + nearby product name).
   - Last resort, if `ANTHROPIC_API_KEY` is set: Claude with a strict JSON schema `{items:[{product, price, size_oz, unit, notes}], fees:[], policies:[]}`.
   - Normalize product names so "Caffè Latte (12 oz)" becomes "Latte". Compute `price_per_oz`.
4. **Snapshots:** normalize the text, hash it, and skip saving if it matches the last snapshot's hash.
5. **`detect_changes(prev, new, our_menu)`:**
   - Change kinds: `price_down`, `price_up` (with `pct`), `item_added`, `item_removed`, `shrinkflation` (same price, smaller size), `fee_added`, `fee_removed`, `policy_changed`.
   - **Severity:** high = a price drop of 10% or more on a product we sell, or any new fee. Medium = a price change under 10%, shrinkflation, or a policy change. Low = everything else.
   - Each change gets a one-sentence `summary`, e.g. "Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 21% below yours."
6. **`check_competitor(session, competitor)`:** run fetch → extract → snapshot → detect → save. Then emit `scan_started`, `change_detected` (one per change) and `scan_finished`, and call `brain.on_change(session, change)` for each change. On errors, emit `error` but **never crash the watcher**.
7. **Watcher:** an asyncio loop that checks web competitors every `WATCH_INTERVAL_SECONDS` (default 10), with a 20s timeout per check.
8. **Tests** using saved HTML in `backend/tests/fixtures_engine/`: extraction from a demo page; price drop; shrinkflation; new fee.
9. **Speed:** a demo-site check must finish in under 1.5s.

**Definition of done:** pressing the main scenario on `/admin` produces a high `price_down` and a high `fee_added` on `/ws` within 15s; the shrinkflation scenario produces `shrinkflation`; the tests pass.

---

### Person 3: The Brain (insights, actions + approval, ask-the-analyst, voice UI commands, threat score, briefing)

**You own:** `backend/app/brain/**`, `backend/tests/test_brain*.py`.
**Branch:** `agent-3-brain`

**LLM rules:**
- Use the Anthropic SDK with model `ANTHROPIC_MODEL` (default `claude-haiku-5-5` for speed) and a 6s timeout.
- **Every function has a template fallback** that runs if Claude errors or no key is set.
- Never invent causes or numbers. Answer only from tracked data.

**Tasks, in order:**
1. **`on_change(session, change)`:**
   - Write a plain-English **insight**.
   - Look for a **connection**: give Claude the competitor's last 14 days of changes and signals. It writes at most one sentence linking them, citing the ids it used, and writes nothing if there's no real link.
   - Create **3 actions**: `match` (price = theirs), `promo` (e.g. "Weekend latte $3.75 Sat–Sun"), `hold` (with a reason).
   - Emit `insight` (with `connection` and `sources`) and `action_suggested`.
   - Then call `recompute_threats` and emit `threat_updated`.
2. **`select_action(session, action_id or option_text)`:**
   - Accept the option as spoken words ("run the weekend promo", "match it", "hold"), fuzzy-matched against the latest insight's actions.
   - Build a **draft**: the new price for `our_menu`, plus a short promo post and a customer email.
   - Set status to `awaiting_approval` and emit `awaiting_approval`.
   - `approve()` applies the draft to `our_menu` and emits `approved` plus `prices_updated`. `deny()` sets status to dismissed.
   - **Nothing changes without approval.**
3. **`ask(session, question, hover)`:**
   - Answer from tracked data only. The prompt says "this", "here" and "that" refer to `hover` (and to the previous hover for "compare these").
   - Return `{answer, sources:[{type, id, label}], anchor: hover.element_id}`, at most 2 sentences, and emit `answer`.
   - If there's no data, say "I don't have data on that."
   - If asked about stocks or investing, say "I don't give investment advice."
4. **`parse_ui_command(text)`:** turn a spoken command into `{action: filter|zoom|compare|open|back|fullscreen|highlight, params}` using a fixed schema.
   - Handle the demo lines with **regex first** ("show me X over the last month", "go back", "compare these", "full screen the chart"), and use Claude only for anything else.
   - Emit `ui_action`, plus a short `toast` text ("Showing Daily Grind · last 30 days").
5. **`recompute_threats(session)`:** score 0–100 per competitor, explainable, and also documented in the README:
   - Price gap: the average over shared products of (our price − their price) / our price, clamped to 0–20%, × 200 → **0–40 points**.
   - Price drops in the last 14 days: +10 each, **max 20**.
   - Distance: <300m = 20, <1km = 10, otherwise 0 → **0–20 points**.
   - A new opening or expansion signal within 1km in the last 14 days: **+10**.
   - Review trend: −10 to +10.
   - The `reason` names the top 2 contributors, e.g. "Threat ↑: prices 21% below you, cut latte this week".
6. **`briefing(session)`:** 3–5 spoken-style sentences about the last 24h, including threat changes. Emit `speak` with the text.
7. **Tests:** the demo change gives 3 actions; select → approve updates our menu; `ask` with a hover on the Daily Grind latte cites that change; the regex UI parser covers the demo lines; a threat score for a known input.

**Definition of done:** the main scenario produces an insight with a correct connection sentence and 3 actions; "run the weekend promo" → approve updates our menu; hover + "why did this drop?" returns an anchored, cited answer in under 3s; everything still works with no API key, using the templates.

---

### Person 4: VoiceOS Integration (manifest + MCP server + cards + confirmations)

**You own:** `voiceos/**`.
**Branch:** `agent-4-voiceos`

**De-risk first:** by 12:30, get ONE tool (`briefing`) working end to end: you speak, the backend gets hit, a card shows. Use a mock server if the backend isn't up yet.

**Tasks, in order:**
1. **Read the VoiceOS docs and follow them exactly** (the SDK is in developer preview): https://docs.voiceos.com/, then `/integrations/how-it-works.md`, `build-with-code.md`, `tools.md`, `intents.md`, `result-cards.md`, `confirmations.md`, `setup-fields.md`, `testing.md`, `reference/manifest.md`, `reference/limits.md`. Write `voiceos/NOTES.md` covering the manifest shape, runtimes, card APIs, confirmations, background tools, egress `domains` and timeouts.
2. **Answer these three questions for the team in NOTES.md by 13:00:**
   - (a) Can an integration receive dictated text or transcripts? If yes, forward each dictation to `POST /api/mentions {text, source:"dictation"}`.
   - (b) Is any on-screen or pointer context passed to tools? If yes, add `track_this()`.
   - (c) Can other tools run while a background tool is running?
3. **Runtime:** `remote-mcp` on :8100 through Person 1's named tunnel if that's straightforward; otherwise `local-mcp` on the presenter's Mac calling `BACKEND_URL`. Setup fields are `API_URL` and `API_TOKEN`; list the tunnel domain in `domains`.
4. **Tools** (§C.7.1). Exact names; each description is a routing rule phrased the way people talk. Every backend call sends `X-Source: voiceos` and `Authorization: Bearer <API_TOKEN>`. Use 8s fetch timeouts.
5. **Confirmations** for `approve` and (stretch) `call`. Read-only tools (`ask`, `show`, `briefing`, `research`) have none.
6. **Cards:** a title + one-line answer + sources for `ask`; the toast text for `show`; the research card summary for `research`; the actions list for alerts.
7. **Fast intents** (if supported) for "go back", "approve", "deny" and "what changed overnight".
8. **Branding:** name "SignalGrid", a radar icon, accent `#22D3EE`.
9. **`voiceos/test_tools.(ts|py)`:** a CLI that calls every tool directly. It must include: post a hover context for the Daily Grind latte → `ask("why did this drop?")` → check the answer mentions the price cut.
10. **`voiceos/README.md`:** install and test steps for the presenter's Mac, plus the exact voice lines from §C.9.

**Definition of done:** every voice line in §C.9 triggers the right tool and shows a card on the presenter's Mac; approval works by voice; `test_tools` passes.

---

### Person 5: Frontend A (shell, threat strip, price grid, alerts + actions + approval, point-and-ask, voice-driven UI)

**You own:** `web/src/app/**`, `web/src/lib/**`, `web/src/state/**`, `web/src/features/grid/**`, `web/src/features/alerts/**`, `web/src/features/ask/**`, `web/index.html`, the Tailwind config, global styles, and `web/package.json` (add the dependencies Person 6 asks for).
**Branch:** `agent-5-web`

**Publish these for Person 6 by 12:45:** UI primitives, `lib/api.ts`, `lib/types.ts`, the WS hook, the store, and **`useHoverContext()`**.

**Tasks, in order:**
1. **Design system:**
   - A dark "war room" look: background `#0B0F14`, panels `#111827` with a 1px `#1F2937` border, accent cyan `#22D3EE`, danger `#F43F5E`, amber `#F59E0B`, green `#10B981`.
   - Inter or Geist, with tabular numbers for prices. Large type for a **1080p projector and the video**.
   - Primitives in `web/src/lib/ui/` (Panel, Badge, Stat, Button, Skeleton, Toast), documented in its README.
2. **Data layer:**
   - A typed API client for every §C.6 endpoint, with types mirroring §C.6 exactly.
   - A WS hook with auto-reconnect.
   - A Zustand store loaded from `GET /api/state` and updated live from events.
   - Until the backend is up, run a mock mode that replays `shared/fixtures/events.jsonl`.
3. **`useHoverContext(element)`:**
   - Any component wraps an element with it to `POST /api/context` on hover, debounced ~150ms. The payload is `{element_id, kind, competitor, product?, date?, value?, label}`.
   - Keep the current and previous hover in the store.
4. **App shell:**
   - Top bar: "SignalGrid · Priya's Café", "Watching 4 competitors · last scan 8s ago", and a slot for Person 6's Listening pill.
   - A **VoiceOS toast** on `voice_command` ("🎙 VoiceOS → ask('why did this drop?')").
   - Layout: threat strip on top; grid and timeline in the middle; alert feed on the right.
5. **Threat strip:** one card per competitor showing name, big score, ↑/↓, the reason line, and a sparkline.
6. **Price grid:**
   - Rows are products. Columns are us, then each competitor.
   - The cheapest cell is highlighted. Changed cells flash, show ↑/↓, and strike through the old price. Phone-sourced prices get a 📞 badge.
   - Every cell uses `useHoverContext`.
7. **Alert feed:**
   - Change cards show the summary, severity color, the connection sentence (when there is one) and **3 action chips**. Clicking a chip calls select.
   - **Amber approval card** with Approve and Deny. It turns green on approval and the grid's "us" column updates.
   - Research cards from Person 6 slide into this feed too. Render their component.
8. **Point-and-ask bubbles:**
   - While an `ask` is pending, the hovered element gets a soft cyan ring.
   - On `answer`, a speech-bubble card appears anchored to `anchor`, with source chips.
   - For "compare these", both hovered elements get rings.
9. **Voice-driven UI:** execute `ui_action` events (filter, zoom, compare, open, back, fullscreen, highlight) with smooth transitions, and show the toast text. Keep a view-history stack so "back" works.
10. **Spoken updates:** speak `speak` events with browser SpeechSynthesis, queued so they never overlap. Add a mute toggle.
11. **Hidden debug panel (`Ctrl+Shift+D`):** a text box for ask, ui and mention commands; approve and deny; force scan; reset; toggle listen. This is the fallback if voice fails on stage or in the video.
12. **States:** loading skeletons, empty states, and a backend-offline banner. No lorem ipsum.

**Definition of done:** with the real backend, the main scenario makes the cell flash and the alert slide in with 3 chips, with no refresh; hover + voice question shows an anchored bubble; "show me Daily Grind over the last month" changes the view; it looks polished at 1920×1080.

---

### Person 6: Listening → Research (backend + UI), Timeline Chart, README, and the 1-Minute Video

**You own:** `backend/app/listen/**`, `backend/tests/test_listen*.py`, `web/src/features/listen/**`, `web/src/features/timeline/**`, `README.md`, `video/**`, and `shared/fixtures/seed_content.json` (optional richer seed content).
**Branch:** `agent-6-listen`

**Tasks, in order:**
1. **`listen.handle_mention(session, text, source)`:**
   - Extract the names of cafés, bakeries and food or drink businesses. Use Claude with a strict schema; fall back to a regex for capitalized words near "café", "coffee" or "bakery".
   - Ignore people's names and unrelated chatter. De-duplicate against tracked competitors and mentions from the last hour.
   - Emit `mention_detected` immediately for each new entity.
   - Then research it in the background: a Nimble web search for name + "Toronto" → location and distance from Priya's café, a menu or prices if found, and recent news.
   - Build a `research_card`: who they are, distance, prices found, news with links, a rough threat score, and a "Track them?" action.
   - Emit `research_ready` within **60s**.
   - **Cache results per entity** in the DB, so a repeat of the same name during the demo returns instantly. Rehearsal warms the cache.
   - **Never invent facts.** Show only what was found, with source links. If nothing was found, say so.
2. **`POST /api/listen {on}`:** emits `listening {on}`. **Transcripts are never stored.** Only the extracted names and the research results are kept.
3. **Listen UI (`features/listen`):**
   - The **Listening pill** in Person 5's top bar slot: off, or on with a pulsing red dot and a live caption of the last few words.
   - Capture the mic with the browser Web Speech API (Chrome) **only while listen mode is on**. Send each final transcript chunk to `POST /api/mentions {text, source:"listen"}`.
   - Turn it off when the tab closes. One click turns it off.
   - **Research card** component labelled "🎧 You mentioned…", which Person 5's feed renders.
4. **Timeline chart (`features/timeline`):**
   - One price line per competitor over time for the selected product.
   - Signal markers: 📰 news, 📍 opening, 💼 hiring.
   - Tooltip on hover. Every point and marker uses `useHoverContext`.
   - Responds to `ui_action` filter and zoom (through the store).
5. **README.md:** the pitch, a Mermaid architecture diagram, setup (`make dev`, env, tunnel, VoiceOS install), the demo script (§C.9), how SignalGrid differs from Visualping, Prisync and Crayon, the honesty and safety rules, the threat formula, what the VoiceOS docs did and didn't support (from Person 4's NOTES.md), and troubleshooting.
6. **Own the 1-minute video** (§C.10):
   - Write `video/shotlist.md` by 13:00.
   - Record at 14:30–15:15 right after the freeze; edit, caption and export by 15:30.
   - Then run the live rehearsals: time each step and file issues to the owners.

**Definition of done:** with listen mode on, saying "apparently a new café called Pilot Coffee opened near Dundas Square" shows a 🎧 card immediately and a research card within 60s; the timeline shows seeded markers and responds to voice; the video file is exported and submitted.

---

## C. Shared contract (everyone follows this exactly)

> Don't change these interfaces unless you're Person 1. If you need a change, write it in `CHANGES_NEEDED.md` on your branch and tell your human.

### C.1 The product

**SignalGrid: the analyst that listens.** It's competitive intelligence for small local businesses (a café, a bakery, a salon) that can't afford Crayon or an analyst. It watches competitors' prices, tells you what changed and what to do about it, and you run it by pointing and talking.

**Demo persona:** Priya runs a small café near Toronto Metropolitan University.

**What makes it different from Visualping, Prisync and Crayon:**
1. **It listens:** mention a café in passing and it researches it.
2. **Point and ask:** hover anything and say "why did this happen?"
3. **It connects the dots:** a price cut gets linked to a new opening nearby.
4. **Alert to action:** every alert comes with 3 responses, chosen by voice and applied only after approval.
5. **Voice runs the dashboard.**

**Honesty and safety rules (non-negotiable):**
- Listen mode is opt-in and always visible. Transcripts are discarded; only extracted names and research are kept. Say in the pitch that anyone else in the room should know when it's on.
- Nothing changes without explicit approval.
- No stock or investment advice, ever.
- Public pages only; respect robots.txt.
- Demo sites are labelled DEMO. Seeded signals for the fake cafés are marked `demo: true` and shown with a small "demo data" tag.
- **Stretch (phone calls):** every call opens with "Hi, I'm an AI assistant calling to ask about your prices for a local business owner," and calls go only to numbers in `CALL_ALLOWLIST`.

**Scope, in order:**
- **Never cut:** the price grid + change alerts; alert → action → approval; listening → research; point-and-ask; voice control of the dashboard.
- **Should-have:** the timeline with markers; threat scores; the connection sentence; the briefing.
- **Stretch (only after 14:00, only if everything above works):** phone calls (Person 6, using Vapi or Retell); live Nimble news per competitor (Person 2); Starbucks stock and earnings markers (context only); the "compare these" view; a before/after screenshot slider.

### C.2 Repo layout and ownership

```
signalgrid/
├── CONTRACT.md, docker-compose.yml, .env.example, Makefile   # Person 1
├── README.md                                                 # Person 6
├── shared/fixtures/                                          # Person 1 creates; others may ADD files only
├── backend/                       # Python 3.11, FastAPI, SQLModel, SQLite
│   ├── requirements.txt           # Person 1 only
│   ├── app/
│   │   ├── main.py, db.py, models.py, schemas.py, events.py, state.py, seed.py, routes/   # Person 1
│   │   ├── engine/                # Person 2: fetch, extract, snapshots, change detection, watcher
│   │   ├── brain/                 # Person 3: insights, actions, ask, ui commands, threat, briefing
│   │   └── listen/                # Person 6: mentions → research cards
│   └── tests/test_<module>.py     # each owner writes their own
├── voiceos/                       # Person 4
├── web/src/
│   ├── app/, lib/, state/         # Person 5
│   ├── features/grid/, alerts/, ask/     # Person 5
│   └── features/listen/, timeline/       # Person 6
├── demo-sites/                    # Person 2
└── video/                         # Person 6
```

### C.3 Ports and environment

| Service | Port | Owner |
|---|---|---|
| backend (REST + WS) | 8000 | 1 |
| voiceos MCP (remote-mcp) | 8100 | 4 |
| web (Vite) | 5173 | 5 |
| demo-sites | 8200 | 2 |

`.env.example`:
```
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-haiku-5-5
NIMBLE_API_KEY=
USE_NIMBLE=true
API_TOKEN=devtoken
BACKEND_URL=http://localhost:8000
PUBLIC_BACKEND_URL=           # named cloudflared tunnel URL
DEMO_SITE_URL=http://localhost:8200
WATCH_INTERVAL_SECONDS=10
OUR_LAT=43.6577
OUR_LNG=-79.3788              # near Toronto Metropolitan University
# stretch
VAPI_API_KEY=
CALL_ALLOWLIST=
```

### C.4 Conventions

- `delta_pct = (their_price − our_price) / our_price × 100`. **Negative means they're cheaper.**
- Prices are in CAD; sizes are in oz.
- All timestamps are ISO 8601 UTC.
- Product names are normalized to the canonical list in §C.9.

### C.5 Data model (SQLModel)

```python
class Competitor:  id, name, slug (unique), kind ("web"|"phone"|"seeded"), url|None, phone|None,
                   distance_m:int|None, last_checked_at|None, status ("ok"|"error"|"checking")
class Snapshot:    id, competitor_id, fetched_at, source ("nimble"|"httpx"|"playwright"|"seed"),
                   content_hash, text, items (JSON), fees (JSON list[str]), policies (JSON list[str])
class Item:        id, competitor_id|None (None = us), product, price, size_oz|None,
                   source ("web"|"phone"|"seed"|"us"), observed_at
class OurMenuItem: id, product, price, size_oz
class Change:      id, competitor_id, detected_at, kind ("price_down"|"price_up"|"item_added"|"item_removed"|
                   "shrinkflation"|"fee_added"|"fee_removed"|"policy_changed"), product|None,
                   before|None, after|None, pct|None, severity ("low"|"medium"|"high"), summary
class Signal:      id, competitor_id|None, type ("news"|"opening"|"review"|"hiring"), headline, url|None,
                   source, at, demo:bool
class Threat:      competitor_id, score:int, prev_score:int, reason, updated_at
class Insight:     id, change_id, text, connection|None, sources (JSON [{type,id,label}]), created_at
class Action:      id, insight_id, kind ("match"|"promo"|"hold"), label,
                   status ("suggested"|"awaiting_approval"|"approved"|"dismissed"), draft (JSON|None)
class Mention:     id, entity, source ("listen"|"dictation"|"debug"), first_seen
class ResearchCard:id, mention_id, name, status ("researching"|"ready"|"not_found"), summary, distance_m|None,
                   prices (JSON), news (JSON [{headline,url,source}]), threat_estimate|None, created_at
```

### C.6 REST API (all under `/api`; writes need `Authorization: Bearer $API_TOKEN`)

| Method & path | Body / query | Returns |
|---|---|---|
| GET `/health` | | `{ok:true}` |
| GET `/state` | | `StateOut` (everything the dashboard needs on load) |
| GET `/competitors` · POST `/competitors` | `{name, url?, phone?}` | `Competitor[]` · `Competitor` |
| POST `/scan/{slug}` | | `{changes: ChangeOut[]}` (synchronous, 20s timeout) |
| GET `/prices` | `?product=` | `PriceGrid` |
| GET `/history` | `?competitor=&product=&days=30` | `[{competitor, product, points:[{at, price}]}]` |
| GET `/changes` · GET `/signals` · GET `/threats` · GET `/insights` | | lists, newest first |
| POST `/actions/select` | `{action_id?}` or `{option_text}` | `ActionOut` (awaiting_approval) |
| POST `/approve` · POST `/deny` | `{action_id?}` (default: the pending one) | `ActionOut` |
| POST `/context` | `HoverContext` | `{ok}` |
| POST `/ask` | `{question}` | `AnswerOut` |
| POST `/ui` | `{command}` | `UiAction` |
| POST `/mentions` | `{text, source}` | `{entities: string[]}` |
| GET `/research` | | `ResearchCard[]` |
| POST `/listen` | `{on: bool}` | `{on}` |
| GET `/briefing` | | `{text, sentences: string[]}` |
| POST `/reset` | | `{ok}` (wipe the DB and re-seed) |
| WS `/ws` | | events (§C.7.2) |

**Shapes:**
```ts
HoverContext { element_id, kind: "price_cell"|"chart_point"|"competitor_card"|"news_marker"|"alert"|"research_card",
               competitor?, product?, date?, value?, label }
ChangeOut    { id, competitor_slug, competitor_name, detected_at, kind, product, before, after, pct, severity, summary }
PriceGrid    { products: string[], columns: [{slug, name, is_us}],
               cells: [{product, slug, price, size_oz, price_per_oz, source, delta_pct, cheapest, changed_at?, prev_price?}] }
ThreatOut    { slug, name, score, prev_score, reason, sparkline: number[] }
InsightOut   { id, change: ChangeOut, text, connection|null, sources, actions: ActionOut[] }
ActionOut    { id, insight_id, kind, label, status, draft: {new_price?, product?, promo_post?, email?}|null }
AnswerOut    { answer, sources: [{type, id, label}], anchor: string|null }
UiAction     { action: "filter"|"zoom"|"compare"|"open"|"back"|"fullscreen"|"highlight", params: object, toast: string }
StateOut     { our_menu, competitors, grid: PriceGrid, threats: ThreatOut[], insights: InsightOut[],
               signals, research: ResearchCard[], listening: boolean, last_scan_at }
```

### C.7 VoiceOS and live events

#### C.7.1 VoiceOS tools (Person 4; each calls the API with `X-Source: voiceos`)

| Tool | User says | Calls | Confirm? |
|---|---|---|---|
| `ask(question)` | "Why did this drop?" / "Should I worry about them?" | POST /ask (the backend attaches the hover context) | no |
| `show(command)` | "Show me Daily Grind over the last month" / "Go back" / "Full screen the chart" | POST /ui | no |
| `research(name)` | "Look into Pilot Coffee" | POST /mentions `{source:"dictation"}` | no |
| `listen(on)` | "Start listening" / "Stop listening" | POST /listen | no |
| `briefing()` | "What changed overnight?" | GET /briefing | no |
| `respond(option)` | "Run the weekend promo" / "Match it" / "Hold" | POST /actions/select `{option_text}` | no |
| `approve()` / `deny()` | "Approve" / "Yes, do it" / "Cancel" | POST /approve, /deny | approve: **yes** |
| `watch(url)` *(stretch)* | "Keep an eye on this" | POST /competitors | yes |
| `call(competitor, question)` *(stretch)* | "Call Joe's Bakery about croissants" | POST /calls | **yes** |

#### C.7.2 WebSocket events (`{type, payload}` on `/ws`)

`scan_started {slug}` · `scan_finished {slug, changes, ms}` · `change_detected ChangeOut` · `prices_updated PriceGrid` · `signal Signal` · `threat_updated ThreatOut` · `insight InsightOut` · `action_suggested ActionOut[]` · `awaiting_approval ActionOut` · `approved ActionOut` · `mention_detected {entity, source}` · `research_ready ResearchCard` · `answer AnswerOut` · `ui_action UiAction` · `listening {on}` · `voice_command {tool, text, at}` · `speak {text}` · `error {where, message}` · *(stretch)* `call_started`, `call_transcript`, `call_ended`

### C.8 Python module interfaces

```python
# engine/  (Person 2)
async def fetch_page(url) -> dict                       # {text, html, source, ms}
def extract_items(text, html) -> dict                   # {items:[{product, price, size_oz, unit}], fees:[], policies:[]}
def detect_changes(prev: Snapshot, new: Snapshot, our_menu) -> list[Change]
async def check_competitor(session, competitor) -> list[Change]
async def start_watcher(app) / stop_watcher()

# brain/   (Person 3)
def on_change(session, change) -> Insight
def select_action(session, action_id: int | None, option_text: str | None) -> Action
def approve(session, action_id: int | None) -> Action
def deny(session, action_id: int | None) -> Action
def ask(session, question: str, hover: dict | None, prev_hover: dict | None) -> dict
def parse_ui_command(text: str) -> dict
def recompute_threats(session) -> list[Threat]
def briefing(session) -> dict

# listen/  (Person 6)
async def handle_mention(session, text: str, source: str) -> list[str]   # returns new entities; researches in background
def set_listening(on: bool) -> bool
```

### C.9 Demo data and live demo script

**Canonical products:** Latte (12oz), Cappuccino (8oz), Drip Coffee (12oz), Cold Brew (16oz), Matcha Latte (12oz), Croissant, Blueberry Muffin (4oz), Breakfast Sandwich.

**Priya's Café (us):** Latte $4.75, Cappuccino $4.25, Drip $2.75, Cold Brew $4.95, Matcha $5.25, Croissant $3.50, Muffin $3.25, Sandwich $7.50.

**Competitors:**
- **Daily Grind:** demo site, 250m away. Latte $4.75 to start; main scenario takes it to **$3.95** and adds a **$0.50 oat-milk fee**.
- **Bean There Café:** demo site, 600m away. Used for the shrinkflation scenario.
- **Joe's Bakery:** phone-only, seeded prices with source `phone`, shown with 📞. A live call is stretch.
- **Starbucks:** seeded from its public menu prices (`seeded`), 400m away.

**Seeded DEMO signals** (`demo:true`):
- "New café 'Corner Bean' opened on Gould St, 200m from Daily Grind" (opening, 3 days ago)
- "Daily Grind posting for 2 baristas" (hiring, 10 days ago)
- 4 weeks of stable price history for everyone, with one Bean There price increase 2 weeks ago

These give Person 3's connection sentence real data to link: *"Daily Grind cut its latte 3 days after Corner Bean opened 200m away."*

**Live demo (5 min):**
1. **Problem (30s):** Priya can't afford an analyst or the time to check competitors.
2. **Listening (45s):** say "Start listening" → the red pill appears. Say to the judges, casually: *"Apparently a new café called Pilot Coffee opened near Dundas Square."* → a 🎧 card appears instantly, then a research card within 60s (cache warmed in rehearsal). Say "Stop listening."
3. **Live change (1 min):** a teammate presses "Daily Grind cuts latte…" on `/admin` → within ~15s the grid cell flashes red, the alert slides in with the connection sentence and 3 chips, and the dashboard highlights it. Say *"Run the weekend promo"* → the amber approval card → *"Approve"* → our menu updates.
4. **Point and ask (45s):** hover the Daily Grind latte cell → *"Why did this drop?"* → an answer bubble next to the cursor, with sources.
5. **Voice UI (30s):** *"Show me Daily Grind over the last month"* → the timeline zooms, with the 📍 Corner Bean marker → *"Go back."*
6. **Briefing (15s):** *"What changed overnight?"* → spoken summary with threat changes.
7. **Close (15s):** "Big companies pay analysts to do this. SignalGrid gives every small business one that listens and looks where you point."

**Fallback:** every step also works from the UI and from the `Ctrl+Shift+D` debug panel. Run `make reset` before every take.

### C.10 The 1-minute video (Person 6 directs; everyone helps record from 14:30)

- **Record against the frozen build.** Use screen recording of the dashboard at 1920×1080 plus phone footage of the speaker. Run `make reset` before each take.
- **Captions throughout.** If you speed up any footage, label it "sped up". The Listening pill must be clearly visible whenever listen mode is on. Show the demo sites' DEMO labels.
- **Shot list:**
  - **0–5s hook:** "What if your dashboard could hear you?" Show Priya talking at the counter next to the dashboard reacting.
  - **5–17s listening:** the Listening pill turns on → "apparently a new café opened by Dundas Square" → 🎧 card → research card.
  - **17–30s change → action:** the admin scenario → cell flashes, alert with the connection sentence → "run the weekend promo" → approve → menu updates.
  - **30–42s point and ask:** cursor on the price drop → "why did this drop?" → answer bubble next to the cursor.
  - **42–52s voice UI:** "Show me Daily Grind over the last month" → timeline with the 📍 marker → "go back".
  - **52–60s end card:** "SignalGrid: the analyst that listens." Show team names.
- **If voice is flaky during recording,** drive it from the debug panel and dub the voice line over the top. Label any shot where you do that "re-enacted" (an honest disclosure that keeps the cut).
- **Export:** MP4, 1080p, ≤60s, with audio normalized. Submit by **15:30**, leaving a buffer before the 16:00 demo. Keep the raw takes as the backup for the live demo.

### C.11 Git workflow

- Person 1 pushes the skeleton, stubs and fixtures to `main` by **12:15**. Everyone else clones and starts at once, using fixtures.
- Branches are named `agent-<n>-<area>`. Only touch paths you own. Rebase on `main` before every merge.
- **Checkpoints:**
  - **12:45:** demo sites are live; the engine detects a change; one VoiceOS tool works; the dashboard renders from `/api/state`.
  - **13:45:** demo steps 1–4 work end to end.
  - **14:30:** steps 5–6 work, polish is done, **feature freeze**. After this, fix bugs only.
- Each backend module needs a smoke test: `pytest backend/tests/test_<module>.py`.
- If you finish early, pick a stretch item **in your own area**. Don't touch other people's files.
