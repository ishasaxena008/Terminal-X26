# SignalGrid — Team Build File (one file for all 6 people)

## 👋 Instructions for the AI coding agent reading this

This one file is shared by all six people on the team. Each person pastes it into their own agent and says which person they are, e.g. **"I am Person 3."**

1. **If your human hasn't said which person they are, ask: "Which person are you (1–6)?" Don't do anything else until they answer.**
2. Build **only** that person's part (§B). Read the whole file so you know what everyone else is building, and connect to their work via the shared contract (§C).
3. **Only edit the files and folders your role owns.** Other agents are editing the rest of the repo at the same time.
4. Start by restating your role and plan in ≤10 lines, then build.

Context: a one-day hackathon (Terminal X26, Toronto). Live 5-minute demos at **4:00pm**, judged "on what runs". Six people, six agents, one git repo. Working beats ambitious.

---

## A. Team roster at a glance

| Person | Role | Owns | Branch | First deliverable |
|---|---|---|---|---|
| **1** | Lead & Core Backend | `backend/app/` core (main, db, models, schemas, events, routes, seed), `shared/fixtures/`, `docker-compose.yml`, `.env.example`, `CONTRACT.md` | `main` → `agent-1-core` | Skeleton + stubs + fixtures on `main` within **20 min** |
| **2** | Scraping & Change Detection | `backend/app/engine/` | `agent-2-engine` | Detects a price change on the demo site by 12:30 |
| **3** | Business Intelligence | `backend/app/intel/` | `agent-3-intel` | Acme battlecard + impact numbers by 13:45 |
| **4** | VoiceOS Integration ⚠️ | `voiceos/` | `agent-4-voiceos` | One voice command → backend → card within **30 min** |
| **5** | Frontend: Shell & Dashboard | `web/src/app`, `lib`, `state`, `features/dashboard`, `features/battlecard`, web config | `agent-5-web-shell` | UI primitives + API/WS hooks published within 45 min |
| **6** | Frontend Screens & Demo | `demo-site/`, `web/src/features/diff`, `impact`, `deals`, `README.md`, seed content | `agent-6-web-demo` | Fake competitor site + `/admin` within 45 min |

**Who's waiting on whom:** everyone waits on Person 1's skeleton → Person 2 needs Person 6's demo site → Person 3 builds on Person 2's changes → Person 4 needs Person 1's API + tunnel → Person 6 builds on Person 5's UI kit. Until each real piece lands, **use `shared/fixtures/`**, and never block.

**Schedule:** 12:00 skeleton on `main` · **12:30** merge #1 · **13:45** merge #2 (demo steps 1–5 work) · **14:45** merge #3 + feature freeze · 15:00–15:45 rehearse 3×, record a backup video · **16:00** demo.

**Ground rules:** only edit your own paths · contract changes go through Person 1 (write them in `CHANGES_NEEDED.md`) · commit small and often, rebase on `main` before merging · at each checkpoint, write 3 lines in `STATUS-person<N>.md` (done / next / blocked) · never commit `.env` or keys.

---

## B. Role instructions

### Person 1: Lead + Core Backend (FastAPI, DB, REST routes, WebSocket hub, repo skeleton)

**You own:** `CONTRACT.md`, `docker-compose.yml`, `.env.example`, `shared/fixtures/`, `backend/app/main.py`, `db.py`, `models.py`, `schemas.py`, `events.py`, `routes/`, `seed.py`, the initial stub packages `backend/app/engine/` and `backend/app/intel/` (Persons 2 and 3 take them over after your first push), and the README stub.
**Branch:** `main for the skeleton, then agent-1-core`
**Start:** **You go first. Everyone is waiting on your skeleton, so push it to `main` within 20 minutes**, even if the routes return fixture data. Then tell your human "skeleton pushed".

**Tasks (in order):**
1. **Repo skeleton (≤20 min, push to `main` immediately).** Create the exact layout in contract §3. Include: `backend/` with `pyproject.toml` or `requirements.txt` (fastapi, uvicorn[standard], sqlmodel, httpx, beautifulsoup4, playwright, python-dotenv, pydantic>=2, pytest); `web/` (`npm create vite@latest` React + TS, Tailwind, framer-motion, so Persons 5 and 6 can start); empty `voiceos/` and `demo-site/` folders with READMEs naming their owners; `.env.example` (§4); `docker-compose.yml` (backend, web, demo-site; voiceos optional); a root `Makefile` or `package.json` scripts with `dev` (runs everything), `seed`, `test`.
2. **Fixtures (same push).** `shared/fixtures/` with realistic JSON for every response shape in §6: `competitors.json`, `changes.json`, `diff.json`, `matrix.json`, `battlecard.json`, `impact.json`, `deals.json`, `drafts.json`, `summary.json`, `events.jsonl` (a sample stream of every WS event type). Use the demo story: Acme Pro $49→$39, a hidden "$5/seat overage" fine-print line; Beta as a second competitor; our plans Starter $19, Pro $49, Business $99.
3. **Stub packages (same push).** `backend/app/engine/__init__.py` and `backend/app/intel/__init__.py` with every function signature from §8, each returning fixture-backed data, plus a module docstring saying "Person 2 owns this" / "Person 3 owns this".
4. **Models + DB** (§5) with SQLModel on SQLite (`backend/data/signalgrid.db`). JSON columns for tiers and features.
5. **All REST routes** (§6), as thin wrappers over the engine and intel functions. Include auth on writes (Bearer `API_TOKEN`), CORS for localhost:5173, and the long-poll `/api/changes/wait`. **`X-Source: voiceos` handling:** routes emit `ui.focus` with the right view (battlecard → "battlecard", impact → "impact", diff/summary → "diff", counterplay → "deals", brief → "brief", matrix/compare → "matrix") and `voice.command`. Plus `POST /api/ui/focus` accepting `{view, slug?, id?, tool?}`.
6. **WebSocket hub** (`events.py`): `/ws`, broadcasting to all clients, with `emit(type, payload)` usable from sync and async code. Send a heartbeat every 20s.
7. **Seed** (`seed.py`, `make seed`): our 3 plans; competitors Acme (`DEMO_SITE_URL/acme/pricing`) and Beta (`DEMO_SITE_URL/beta/pricing`); 2 weeks of history snapshots for both (e.g. Acme raised Business 2 weeks ago, Beta added a tier 5 days ago) with the matching Change rows; 8 deals (3 evaluating Acme, 2 Beta, 3 none). Person 6 may hand you better seed content as `shared/fixtures/seed_content.json`. Load it if present.
8. **Startup:** create tables, seed if empty, and start the watcher (`engine.start_watcher`).
9. **Integration duty (from 12:30 on):** you're the merger. Pull every branch, run `make dev`, fix integration glitches *in your own files*, and tell the owner about glitches in theirs. Keep `main` runnable at all times.
10. **Tunnel:** document and test `cloudflared tunnel --url http://localhost:8000` (and :8100 for the MCP server), so VoiceOS on the presenter's Mac can reach us. Put the steps in the README.

**Definition of done:** `make dev` starts backend, web and demo-site; every §6 endpoint returns contract-shaped JSON; WS events reach a browser; seed data loads; `pytest backend/tests/test_api.py` passes (it hits every endpoint once).

---

### Person 2: Scraping, Extraction & Diff Engine

**You own:** `backend/app/engine/**` and `backend/tests/test_engine*.py`.
**Branch:** `agent-2-engine`
**Start:** Until Person 1's skeleton lands (~20 min), read the Nimble docs and prototype extraction against the demo-site fixtures in a scratch file inside `backend/app/engine/`.

**Tasks (in order):**
1. **`fetch_page(url)`**: try the **Nimble Extract API** first when `USE_NIMBLE=true` and `NIMBLE_API_KEY` is set. Read the docs at https://docs.nimbleway.com/ (Extract quickstart and API reference, JS rendering on) and use the official Python SDK or REST, whichever is faster to get working. Fall back to `httpx` (8s timeout, desktop user-agent), then to Playwright headless Chromium if the page needs JS or httpx fails. Return `{text, html, source, ms}`. **localhost / demo-site URLs skip Nimble** (it can't reach them) and go straight to httpx.
2. **`extract_tiers(text, html)`**: robust heuristic extraction of pricing tiers. Detect tier cards (repeated sibling blocks containing a price pattern like `$49`, `$49/mo`, `€39 per month`, `Free`, `Contact sales`), the tier name (heading in the card), monthly price (normalize annual to monthly when labeled), currency, billing, features (list items in the card), and **fine print** (small text, footnotes, asterisks, anything under "terms/fees/limits"). Also support an explicit hook: if the page contains `data-tier`, `data-price` and `data-feature` attributes, use them (Person 6's demo-site will include these, which makes the demo bulletproof). Optional: if `USE_LLM_POLISH` and `GEMINI_API_KEY` are set, use Gemini as a last-resort extractor, returning the same schema.
3. **Snapshots:** normalize text (collapse whitespace, strip dates/timestamps and nonces), hash it, and skip saving if the hash equals the latest snapshot's.
4. **`diff_snapshots(prev, new, our_plans)`**: match tiers by name (case-insensitive, fuzzy ≥0.8), then produce typed changes: `price_drop`, `price_increase` (with `pct_change`), `tier_added`, `tier_removed`, `feature_added`, `feature_removed`, `fine_print` (any fine-print line added, removed or changed). Write a one-sentence human `summary` for each, e.g. "Acme cut Pro from $49 to $39/mo (−20%), now 20% below our Pro." Also return a word-level redline `text_ops` (difflib on word tokens, merging adjacent ops) for the DiffOut.
5. **`match_tier` + `score_severity`** per contract §2 (items 5 and 7). Matching uses the price band (±40%) plus Jaccard feature overlap, and the name as a tiebreaker. Severity rules are exactly as in the contract, with the fee/limit keyword list.
6. **`check_competitor`**: emit `check.started` → fetch → extract → snapshot → diff against the previous snapshot → save Change rows → emit `change.detected` for each one, plus `competitor.updated` and `check.finished`. For high-severity changes, call `intel.flag_deals_at_risk(session, change)` and emit `deals.at_risk`. On errors, set status "error" and `last_error`, and emit `check.failed`, but never crash the watcher.
7. **Watcher:** an asyncio background task checking all non-muted competitors every `WATCH_INTERVAL_SECONDS`, with a concurrency limit of 3 and a per-check timeout of 25s.
8. **`build_matrix(session)`**: MatrixOut per contract.
9. **Tests** with saved HTML fixtures (put them in `backend/tests/fixtures_engine/`): extraction from (a) the demo-site markup, (b) a generic SaaS pricing page saved as HTML, (c) a price change, (d) a fine-print-only change, (e) a tier added or removed.
10. **Speed:** a demo-site check must finish in <1.5s, so the change shows up within one watch interval on stage.

**Definition of done:** Editing a price on the demo-site admin produces the right typed Change with the right severity and summary within 15s, visible as `change.detected` on `/ws`; a real public pricing page (pick one, e.g. a well-known SaaS) extracts at least tier names and prices via Nimble or the fallback; the tests pass.

---

### Person 3: Intelligence Layer (battlecards, revenue impact, deals, counter-play, summaries)

**You own:** `backend/app/intel/**` and `backend/tests/test_intel*.py`.
**Branch:** `agent-3-intel`
**Start:** Until the skeleton lands, design your templates and impact math in a scratch file. Code against the §5 models and §6 shapes, using `shared/fixtures/` as input data.

**Tasks (in order):**
1. **`battlecard(session, competitor)`** → BattlecardOut. Template-driven from live data (latest tiers, matched plans, the last 30 days of changes):
   - `headline`: e.g. "Acme is now 20% cheaper on Pro, but they just added a hidden $5/seat overage."
   - 3 bullets: (1) price position vs. our matched plan, (2) the most important recent change, (3) their weak spot. Find the weak spot from features we have that they lack, fine-print fees or limits, or recent price *increases* elsewhere.
   - 2 objections + responses, from a small library keyed by situation ("They're cheaper" → total cost incl. overages; "They have feature X" → our equivalent, or the roadmap; "We're already evaluating them" → switching cost and support).
   - Keep every string short enough to read on a VoiceOS card (bullets ≤ 110 chars).
   - Optional: if `USE_LLM_POLISH` and `GEMINI_API_KEY` are set, rewrite the bullets for tone with Gemini (with a 4s timeout, falling back to the template).
2. **`impact(session, competitor, match, churn_pct)`** → ImpactOut. A simple, explainable model:
   - `customers_exposed` = our customers on the matched plan.
   - `churn_pct_assumed` = a default curve on the price gap (e.g. 0.5% churn per 1% undercut, capped at 15%), unless given.
   - `revenue_at_risk_monthly` = exposed × churn × our price.
   - `if_match`: new price = their price, margin cost = exposed × (our − their), margin after.
   - `recommendation`: "match" if at-risk > margin cost × 1.2, "hold" if the gap is < 5%, else "partial" (meet halfway).
   - `rationale`: one sentence.
   - Also expose a pure function `simulate(our_price, their_price, customers, churn_pct, margin_pct)` for the web slider (Person 1 can add a `/api/impact/simulate` route if needed; note it in `CHANGES_NEEDED.md`).
3. **`flag_deals_at_risk(session, change)`**: for high-severity changes, mark open deals evaluating that competitor as `at_risk`, and return their ids.
4. **`counterplay(session, competitor, deal_ids)`** → Draft rows (status "draft"), one per at-risk deal (or the given ids). Templated emails personalized with the account, contact, the competitor's change, our counter (price match, partial discount or value framing, depending on the impact recommendation), and a clear CTA. Subject ≤ 60 chars. Optional Gemini polish behind the flag.
5. **`summary(session, competitor_slug, since)`** → SummaryOut, with counts by severity, changes grouped by competitor, and a one-sentence `headline` ("2 high-severity changes: Acme cut Pro 20% and added an overage fee.").
6. **Tests:** battlecard for the Acme demo scenario; impact numbers for a known input; counterplay generates N drafts for N at-risk deals; summary counts.

**Definition of done:** For the seeded Acme price drop, `/api/battlecard/acme` returns a sharp, correct battlecard that mentions the hidden overage; `/api/impact/acme` returns sensible numbers and a recommendation; counter-play creates personalized drafts for the 3 Acme deals; the tests pass.

---

### Person 4: VoiceOS Integration (manifest + remote MCP server + cards + confirmations)

**You own:** `voiceos/**`.
**Branch:** `agent-4-voiceos`
**Start:** **Your piece is the biggest unknown in the project, so de-risk it first.** In the first 30 minutes, get ONE tool (`list_competitors`) working end to end: you speak in VoiceOS, our backend gets hit, a card shows. Use fixtures or a tiny mock server if the backend isn't up yet.

**Tasks (in order):**
1. **Read the VoiceOS integration docs first, and follow them exactly** (the SDK is in developer preview, so the docs are the source of truth): https://docs.voiceos.com/ , then `/integrations/how-it-works.md`, `/integrations/build-with-code.md`, `/integrations/tools.md`, `/integrations/intents.md`, `/integrations/result-cards.md`, `/integrations/confirmations.md`, `/integrations/setup-fields.md`, `/integrations/widgets.md`, `/integrations/testing.md`, `/integrations/branding.md`, `/integrations/reference/manifest.md`, `/integrations/reference/limits.md` (all under https://docs.voiceos.com). Write a short `voiceos/NOTES.md` covering what you learned: the manifest shape, runtimes, card APIs (`glanceResult`/`widgetResult`), confirmations, background tools + `notify`, egress `domains`, and timeouts.
2. Key facts to design around (verify each): an integration is `voiceos.integration.json` + a standard MCP server; runtimes are `local-mcp` (stdio) or `remote-mcp` (Streamable HTTP that we host); the agent picks tools from their `description`, so write each as a routing rule phrased the way users speak; tool results are JSON text the model reads, plus natively rendered cards; sync tools should return well under 30s (use 8s fetch timeouts); long work uses `execution.mode: "background"` + the `background` permission, and the handler must await completion; acting tools can have a `confirmation` view; egress is limited to the listed `domains`; setup fields arrive as env vars.
3. **Pick the runtime:** use `remote-mcp` on port 8100 if it's straightforward, reachable through a cloudflared tunnel. Otherwise use `local-mcp` on the presenter's Mac, calling `BACKEND_URL` / `PUBLIC_BACKEND_URL`. Use whatever language the docs' examples use (likely TypeScript/Node).
4. **Implement every tool in contract §7.1** with exact names, routing-rule descriptions, and every property described. All backend calls send `X-Source: voiceos` and `Authorization: Bearer <API_TOKEN>` (setup fields: `BACKEND_URL`, `API_TOKEN`; list our tunnel domain in `domains`). On every tool call, also `POST /api/ui/focus` with the right view and a `tool` field, so the dashboard reacts on screen.
5. **Fuzzy competitor resolution:** match the spoken name against GET /competitors (lowercase, strip "inc/corp", Levenshtein). Ask a clarifying question via an error message if it's ambiguous.
6. **Cards:** beautiful, scannable result cards. Battlecard = headline + 3 bullets; changes = a list with severity color and the summary; impact = a big at-risk number + recommendation; brief = headline + counts. Keep the text the model narrates short and speakable.
7. **Confirmations:** `track_competitor` and `counter_play`. counter_play flow: call POST /counterplay to make the drafts, show a confirmation listing the affected accounts, and on confirm call POST /drafts/queue. Read-only tools skip confirmation.
8. **Background tool `watch_for_changes(minutes=10)`:** loops GET `/api/changes/wait?since=…&timeout=25` until a change arrives or time is up, then returns the change card (use `notify` if supported). Make it cancel-safe.
9. **Fast intents** (if supported) for "pull up the battlecard for …", "anything new", "who are we tracking".
10. **Branding:** name "SignalGrid", a radar/signal icon, accent `#22D3EE` (cyan).
11. **`voiceos/test_tools.(ts|py)`:** a CLI that calls every tool directly against the running backend, so we can test without speaking. **`voiceos/README.md`:** exact install-and-test steps for the presenter's Mac, plus the demo voice lines.
12. **Answer two unknowns and write them in NOTES.md for the team:** (a) can the agent chain two of our tools in one utterance? (b) is any point-and-ask / on-screen context passed to tools? If (b) works, add `track_this_page()`, which uses the URL the user is looking at.

**Definition of done:** On the presenter's Mac, every demo voice line in contract §9 triggers the right tool, shows a good card, and makes the dashboard react via `ui.focus`; the counter-play confirmation works; `watch_for_changes` reports the live Acme price drop; `test_tools` passes.

---

### Person 5: Frontend A: App Shell, Live Dashboard, Price Matrix, Alerts, Battlecard Overlay

**You own:** `web/src/app/**`, `web/src/lib/**`, `web/src/state/**`, `web/src/features/dashboard/**`, `web/src/features/battlecard/**`, `web/index.html`, `web/tailwind.config.*`, global styles, plus `web/package.json` (coordinate any dependency additions Person 6 asks for).
**Branch:** `agent-5-web-shell`
**Start:** Start against `shared/fixtures/` (a mock API + replaying `events.jsonl` on a timer) so you never wait on the backend. Switch to the real API with `VITE_API_URL`. **Publish the API client, WS hook, store and the design tokens and UI primitives early (first 45 min)**, because Person 6 builds on them.

**Tasks (in order):**
1. **Design system (first):** a dark "war room" aesthetic. Background `#0B0F14`, panels `#111827` with a 1px `#1F2937` border, accent cyan `#22D3EE`, danger `#F43F5E`, warning `#F59E0B`, success `#10B981`. Inter or Geist; tabular numbers for prices. Export primitives in `web/src/lib/ui/` (Panel, Badge(severity), Stat, Button, Skeleton, Toast) and document them in `web/src/lib/ui/README.md` for Person 6. Designed for a **1080p projector**, so use large type and high contrast.
2. **Data layer:** typed API client (`lib/api.ts`) for every §6 endpoint, with TS types mirroring §6 exactly (`lib/types.ts`); a WebSocket hook with auto-reconnect and backoff; a Zustand (or similar) store holding competitors, changes, matrix, deals and drafts, updated live from WS events; a `useFocus()` hook that reacts to `ui.focus` events by navigating or opening the right view. **Export these for Person 6.**
3. **App shell:** a top bar with the SignalGrid logo (radar glyph), live connection dot, "Watching N competitors · next scan in Xs" countdown, and a **VoiceOS activity toast** for `voice.command` events ("🎙 VoiceOS → pull_battlecard(Acme)"); left nav (Dashboard, Diff, Impact, Deals); routing with views addressable by `ui.focus`.
4. **Dashboard (3-column war room):**
   - **Left:** competitor list (name, favicon, status, last checked, open high-severity count, mute state) and an "Add competitor" form (name + URL).
   - **Center:** **price matrix** (our plans as rows, competitors as columns, cells show their matched tier price + delta %, red when cheaper than us, animating when a value changes) and an "Our plans" strip.
   - **Right:** a live **alerts feed** of `change.detected` items with severity color, the summary sentence, relative time, and ack. A new high-severity alert slides in with a red pulse and a subtle sound (toggleable).
5. **Battlecard overlay:** opens on `ui.focus {view:"battlecard"}` or a click. A full-height slide-over with the headline, 3 bullets with icons, the price-position mini chart (our vs. their bar), objection handlers as expandable cards, recent changes, and "Copy" / "Share link" buttons. It must look stunning on a projector. It's the hero moment of the demo.
6. **Brief view** for `ui.focus {view:"brief"}`: a modal with the SummaryOut headline and grouped changes.
7. **Hidden debug panel** (`Ctrl+Shift+D`): buttons that hit the endpoints for each demo step (check now, battlecard, impact, counterplay, brief) and post `ui.focus`. This is the emergency fallback if voice fails on stage.
8. **States:** loading skeletons, empty states, a backend-offline banner. No lorem ipsum.

**Definition of done:** With the real backend: the dashboard updates live when the demo-site price changes (alert slides in, matrix cell turns red, without a refresh); a VoiceOS tool call opens the battlecard overlay via `ui.focus` within 1s; it looks polished at 1920×1080; Person 6 is successfully using your exported hooks and primitives.

---

### Person 6: Frontend B + Demo: Redline Diff & History, Impact Simulator, Deals/Counter-play, Fake Competitor Site, Seed Content, README

**You own:** `web/src/features/diff/**`, `web/src/features/impact/**`, `web/src/features/deals/**`, `demo-site/**`, `shared/fixtures/seed_content.json`, `README.md` (after Person 1's stub), and optional PostHog wiring in your own features.
**Branch:** `agent-6-web-demo`
**Start:** **Build the demo-site first (first 45 min)**, because Person 2 needs it to test extraction and the whole demo depends on it. Then do the frontend features, using Person 5's exported API client, store, `useFocus` and UI primitives (until they land, build against `shared/fixtures/` with local stand-ins that match the same names).

**Tasks (in order):**
1. **demo-site (port 8200):** a tiny FastAPI (or static + JSON) app serving two realistic fake competitor pricing pages: **Acme** at `/acme/pricing` and **Beta** at `/beta/pricing`. They should look like real SaaS pricing pages: hero, 3–4 tier cards, feature lists, an FAQ, and a fine-print footer. Every tier card carries `data-tier`, `data-price` and `data-feature` attributes, and the fine print uses `data-fineprint` (Person 2's extractor uses these). Data lives in `demo-site/data/*.json`.
   - **Admin editor at `/admin`** (for the teammate on stage): a clean control panel to change any price, add or remove a feature, toggle a fine-print line, or add or remove a tier, with changes saved instantly. Add **one-click "scenario" buttons:** "Acme cuts Pro to $39", "Acme adds $5/seat overage (fine print)", "Beta removes Free tier", and "Reset all".
   - No caching headers, so every fetch sees the latest state.
2. **Seed content:** `shared/fixtures/seed_content.json` with our 3 plans (with features, margin %, customer counts), 8 realistic deals (accounts, contacts, values, stages, who's evaluating whom), and 2 weeks of history versions of Acme and Beta pages (as tier JSON + text), so the History timeline looks lived-in. Hand it to Person 1, whose `seed.py` loads it.
3. **Redline diff viewer** (`features/diff`), opened by `ui.focus {view:"diff"}`:
   - A **structured diff** at the top: tier cards before → after, with changed prices struck through in red and new prices in green, added or removed features marked, and fine-print changes in an amber "Hidden change" callout.
   - Below it, a **full-text redline** from `text_ops` (insertions green-underlined, deletions red-struck), with "jump to next change".
   - A **History timeline** scrubber across the competitor's snapshots: pick any two points to diff (calls `/api/diff?from&to`).
4. **Impact simulator** (`features/impact`), opened by `ui.focus {view:"impact"}`: a big "Revenue at risk / month" number, sliders for churn % and our price (from "hold" to "match"), and a live chart of revenue at risk vs. margin cost as the price moves. Recompute client-side with the same formula as Person 3's `simulate()` (copy the formula from the contract/intel module; ask Person 3 for it). Show the recommendation badge (match / partial / hold) with its rationale.
5. **Deals & counter-play panel** (`features/deals`), opened by `ui.focus {view:"deals"}`: a deals table (account, value, stage, competitor, at-risk badge that pulses when newly flagged via `deals.at_risk`), a drafts list (subject, account, status draft→queued with an animated transition on `drafts.updated`), and a draft preview pane.
6. **Optional, PostHog:** if `VITE_POSTHOG_KEY` is set, capture `battlecard_opened`, `diff_viewed`, `impact_simulated`, `counterplay_queued`, `voice_command` (subscribe to the store). Keep it isolated in your features.
7. **README.md** (replacing Person 1's stub): the pitch, a Mermaid architecture diagram, setup (`make dev`, env, tunnel, VoiceOS install pointing at `voiceos/README.md`), **the exact demo script** from contract §9 with the admin scenario buttons to press, and troubleshooting.
8. **Rehearsal owner (from 14:45):** run the demo script end to end 3×, time each step, and file issues to the owners. Record the backup video at 15:30.

**Definition of done:** Pressing "Acme cuts Pro to $39" + "adds overage" on `/admin` produces a gorgeous redline diff (structured + text) within 15s; the simulator responds smoothly to the sliders; counter-play drafts animate from draft to queued; the README demo script works start to finish.

---

## C. Shared contract (everyone follows this exactly)


> Every agent gets this whole file. It is the single source of truth for what we're building, who owns what, and how the pieces connect. **Do not change the interfaces here unless you're Person 1 (Lead).** If you need a change, write it in `CHANGES_NEEDED.md` on your branch and tell your human. Person 1 merges contract changes and bumps the version.

### C.1. The product

**SignalGrid** is a live competitive-intelligence web app for sales teams and founders. It watches competitors' pricing pages, detects exactly what changed (prices, tiers, features, fine print), works out what it means for *your* business (revenue at risk, affected deals), and gives reps an instant battlecard. **VoiceOS** is the hands-free control layer: a rep on a live call can quietly say "pull up the battlecard for Acme", and it appears on the dashboard and in the VoiceOS notch.

**Pitch line:** "Competitors change prices in silence. SignalGrid notices in seconds, and your rep has the answer mid-call."

**Why it isn't just VoiceOS dictation:** the monitoring, snapshot history, diffing, tier matching, impact math and deals live in our app. VoiceOS is the remote control, and the result cards are a private second screen for the rep.

### C.2. Features

#### Must-have (the demo depends on these)
1. **Track a competitor:** add a name + pricing page URL from the UI or by voice.
2. **Fetch & extract:** get the page via the **Nimble Extract API** (JS rendering). Fall back to `httpx` + BeautifulSoup, then Playwright. Extract structured **pricing tiers** (name, monthly price, currency, features) plus the cleaned full page text.
3. **Snapshots:** store every fetch, de-duplicated by content hash.
4. **Diff engine:** compare the latest snapshot to the previous one and produce typed **Changes**: price drop/increase, tier added/removed, feature added/removed, fine-print change. Also produce a word-level text redline.
5. **Severity scoring:** high = a matched tier undercuts us by ≥10%, or a feature we rely on is removed. Medium = a price change <10%, or a fine-print change containing fee/limit keywords ("fee", "overage", "limit", "cap", "minimum", "annual only", "per seat"). Low = everything else.
6. **Watcher:** polls every tracked competitor (`WATCH_INTERVAL_SECONDS`, default 15 for the demo) and broadcasts changes live.
7. **Tier matching:** map each competitor tier to our closest plan (price band + feature overlap), so "compare to our Pro" is automatic.
8. **Price matrix:** our plans vs. each competitor's matched tier, with deltas color-coded.
9. **Alerts feed:** live list of changes, by severity.
10. **Battlecard:** for a competitor, a headline, 3 bullets (price position, what just changed, their weak spot) and 2 objection handlers. Built from templates over live data (no LLM required). An optional Gemini polish behind a flag.
11. **"What changed since…":** a summary of changes for a competitor (or all of them) since a time.
12. **VoiceOS integration** with the tools in §7.

#### Should-have (this is what wins)
13. **Revenue impact simulator:** revenue at risk if we don't match, vs. the margin cost if we do. A slider on the dashboard, and a voice answer.
14. **Deals (built-in mini CRM):** seeded open deals, each tagged with the competitor they're evaluating. When a high-severity change hits a competitor, the affected deals are flagged.
15. **Counter-play drafts:** for the affected deals, templated email drafts (with an optional Gemini polish). VoiceOS shows a confirmation before they're "queued". Queued drafts show in a Deals panel. (Optional: push to Plyxl if a teammate confirms its API at the sponsor table. Not required.)
16. **"Anything new?" brief:** everything since the user last asked.
17. **Voice → screen focus:** whenever a VoiceOS tool runs, the dashboard jumps to the relevant view (battlecard overlay, diff, simulator). This is crucial for the demo.
18. **History timeline:** a scrubber through a competitor's snapshots, with the diff between any two.

#### Stretch
19. Mute/snooze a competitor.
20. Shareable battlecard link.
21. PostHog analytics events (battlecard_opened, change_detected, counterplay_queued, voice_command).
22. Deploy to Fly.io.

#### Out of scope
Auth/multi-tenant, real email sending, real CRM writes, scraping behind logins.

### C.3. Repo layout & ownership

```
signalgrid/
├── CONTRACT.md                 # this file (Person 1 owns)
├── README.md                   # Person 6 owns (Person 1 writes the first stub)
├── docker-compose.yml          # Person 1
├── .env.example                # Person 1
├── shared/
│   └── fixtures/*.json         # Person 1 creates; everyone may ADD files, never edit others'
├── backend/                    # Python 3.11, FastAPI, SQLModel, SQLite
│   ├── app/
│   │   ├── main.py             # Person 1 — app, CORS, router mounting, startup
│   │   ├── db.py, models.py    # Person 1
│   │   ├── schemas.py          # Person 1 — Pydantic response models (= §5)
│   │   ├── events.py           # Person 1 — websocket hub + emit()
│   │   ├── routes/             # Person 1 — all REST routes (thin; they call engine/intel)
│   │   ├── seed.py             # Person 1 (Person 6 supplies the seed content)
│   │   ├── engine/             # Person 2 — fetch, extract, snapshot, diff, severity, watcher, tier matching
│   │   └── intel/              # Person 3 — battlecards, impact, deals, counter-play, summaries
│   └── tests/                  # each agent adds tests for its own module: tests/test_<module>.py
├── voiceos/                    # Person 4 — VoiceOS integration (manifest + MCP server)
├── web/                        # React + Vite + TS + Tailwind + Framer Motion
│   └── src/
│       ├── app/, lib/, state/  # Person 5 — shell, routing, api client, ws client, store
│       ├── features/dashboard/ # Person 5 — price matrix, alerts feed, competitor list
│       ├── features/battlecard/# Person 5 — battlecard overlay
│       ├── features/diff/      # Person 6 — redline diff viewer + history timeline
│       ├── features/impact/    # Person 6 — simulator panel
│       └── features/deals/     # Person 6 — deals + counter-play panel
└── demo-site/                  # Person 6 — fake competitor "Acme" pricing site + live admin editor
```

**Rule: only edit files you own.** If you need something from another module, code against the interface in this contract, using the fixtures until the real thing lands.

### C.4. Ports & environment

| Service | Port | Owner |
|---|---|---|
| backend (FastAPI, REST + WS) | 8000 | 1 |
| voiceos MCP server (remote-mcp, Streamable HTTP) | 8100 | 4 |
| web (Vite dev) | 5173 | 5 |
| demo-site (fake competitor) | 8200 | 6 |

`.env.example`:
```
NIMBLE_API_KEY=
USE_NIMBLE=true            # false → fallback fetchers only
WATCH_INTERVAL_SECONDS=15
GEMINI_API_KEY=            # optional, polish only
USE_LLM_POLISH=false
API_TOKEN=devtoken         # bearer token for /api/* writes and the MCP server
BACKEND_URL=http://localhost:8000
PUBLIC_BACKEND_URL=        # tunnel URL for VoiceOS (cloudflared)
POSTHOG_KEY=               # optional
DEMO_SITE_URL=http://localhost:8200
```

### C.5. Data model (SQLModel; Person 1 implements, everyone codes against it)

```python
class Competitor:  id:int, name:str, slug:str (unique, lowercase), url:str, created_at:datetime,
                   last_checked_at:datetime|None, status:str ("ok"|"error"|"checking"),
                   last_error:str|None, muted_until:datetime|None
class Snapshot:    id:int, competitor_id:int, fetched_at:datetime, source:str ("nimble"|"httpx"|"playwright"|"seed"),
                   content_hash:str, text:str, tiers:list[Tier] (JSON column)
class Tier (JSON): name:str, price_monthly:float|None, currency:str="USD", billing:str ("monthly"|"annual"|"custom"),
                   features:list[str], fine_print:list[str]
class Change:      id:int, competitor_id:int, from_snapshot_id:int, to_snapshot_id:int, detected_at:datetime,
                   kind:str ("price_drop"|"price_increase"|"tier_added"|"tier_removed"|"feature_added"|"feature_removed"|"fine_print"),
                   tier_name:str|None, old_value:str|None, new_value:str|None, pct_change:float|None,
                   severity:str ("low"|"medium"|"high"), summary:str (one human sentence),
                   matched_our_plan:str|None, acknowledged:bool=False
class OurPlan:     id:int, name:str, price_monthly:float, features:list[str] (JSON), margin_pct:float, customers:int
class Deal:        id:int, account:str, contact_name:str, contact_email:str, value_annual:float,
                   stage:str ("discovery"|"evaluation"|"negotiation"), competitor_id:int|None, owner:str,
                   at_risk:bool=False
class Draft:       id:int, deal_id:int, change_id:int|None, subject:str, body:str,
                   status:str ("draft"|"queued"), created_at:datetime
class AppState:    key:str, value:str   # e.g. "last_brief_at"
```

### C.6. REST API (Person 1 implements the routes; they call the engine/intel functions in §8)

All under `/api`. JSON. Writes need `Authorization: Bearer $API_TOKEN`. Reads are open in dev. Every write and every read whose request has the header `X-Source: voiceos` must also emit a `ui.focus` event (§7.2).

| Method & path | Body / query | Returns |
|---|---|---|
| GET `/api/health` | | `{ok:true}` |
| GET `/api/competitors` | | `CompetitorOut[]` (each with latest tiers, last change, open high-severity count) |
| POST `/api/competitors` | `{name, url}` | `CompetitorOut` (triggers an immediate check) |
| GET `/api/competitors/{slug}` | | `CompetitorOut` + `snapshots:[{id,fetched_at,source}]` |
| DELETE `/api/competitors/{slug}` | | `{ok}` |
| POST `/api/competitors/{slug}/check` | | `{changes: ChangeOut[]}` (check now, synchronously, timeout 25s) |
| POST `/api/competitors/{slug}/mute` | `{hours}` | `CompetitorOut` |
| GET `/api/changes` | `?competitor=slug&since=ISO&severity=high` | `ChangeOut[]` newest first |
| POST `/api/changes/{id}/ack` | | `ChangeOut` |
| GET `/api/changes/wait` | `?since=ISO&timeout=25` | long-poll: returns `ChangeOut[]` as soon as any new change appears (or `[]` on timeout). Used by a VoiceOS background tool. |
| GET `/api/diff` | `?competitor=slug&from=snapshotId&to=snapshotId` (defaults: previous → latest) | `DiffOut` |
| GET `/api/matrix` | | `MatrixOut` |
| GET `/api/plans` | | `OurPlan[]` |
| GET `/api/battlecard/{slug}` | | `BattlecardOut` |
| GET `/api/impact/{slug}` | `?match=true|false&churn_pct=…` | `ImpactOut` |
| GET `/api/deals` | `?competitor=slug&at_risk=true` | `DealOut[]` |
| POST `/api/counterplay/{slug}` | `{deal_ids?:int[]}` | `DraftOut[]` (status "draft") |
| POST `/api/drafts/queue` | `{draft_ids:int[]}` | `DraftOut[]` (status "queued") |
| GET `/api/summary` | `?competitor=slug&since=ISO` | `SummaryOut` |
| GET `/api/brief` | | `SummaryOut` since `last_brief_at`, then updates `last_brief_at` |
| POST `/api/ui/focus` | `{view, slug?, id?}` | `{ok}` (just emits `ui.focus`) |
| WS `/ws` | | event stream (§7.2) |

#### Response shapes (`backend/app/schemas.py`; fixtures in `shared/fixtures/` mirror them exactly)
```ts
CompetitorOut { id, name, slug, url, status, last_checked_at, last_error, muted_until,
                tiers: Tier[], last_change: ChangeOut|null, open_high: number }
ChangeOut     { id, competitor_slug, competitor_name, detected_at, kind, tier_name, old_value, new_value,
                pct_change, severity, summary, matched_our_plan, acknowledged }
DiffOut       { competitor_slug, from: {id, fetched_at}, to: {id, fetched_at},
                changes: ChangeOut[],
                text_ops: [{op: "equal"|"insert"|"delete", text: string}],   // word-level redline
                tiers_before: Tier[], tiers_after: Tier[] }
MatrixOut     { our_plans: OurPlan[],
                rows: [{ our_plan, cells: [{ competitor_slug, competitor_name, tier_name, price_monthly,
                                              delta_pct, cheaper: boolean }] }] }
BattlecardOut { competitor_slug, competitor_name, generated_at, headline,
                bullets: [string, string, string],
                objections: [{ objection, response }, { objection, response }],
                price_position: { our_plan, our_price, their_tier, their_price, delta_pct },
                recent_changes: ChangeOut[] }
ImpactOut     { competitor_slug, our_plan, our_price, their_price, delta_pct,
                customers_exposed, churn_pct_assumed, revenue_at_risk_monthly,
                if_match: { new_price, margin_cost_monthly, margin_pct_after },
                recommendation: "match"|"hold"|"partial", rationale: string }
DealOut       { id, account, contact_name, value_annual, stage, competitor_slug, owner, at_risk }
DraftOut      { id, deal_id, account, subject, body, status, created_at }
SummaryOut    { since, until, total_changes, high, medium, low,
                by_competitor: [{ slug, name, changes: ChangeOut[] }], headline: string }
```

### C.7. VoiceOS & live events

#### 7.1 VoiceOS tools (Person 4 builds; each calls the REST API above with header `X-Source: voiceos`)
| Tool | User says | Calls | Card | Confirm? |
|---|---|---|---|---|
| `track_competitor(name, url)` | "Track Acme's pricing at acme.com/pricing" | POST /competitors | tiers found | yes |
| `list_competitors()` | "Who are we tracking?" | GET /competitors | list + status | no |
| `check_competitor(competitor)` | "Check Acme now" | POST /…/check | changes found | no |
| `whats_changed(competitor?, since?)` | "What changed on Acme's pricing since last week?" | GET /summary | change list | no |
| `compare_plans(competitor, our_plan?)` | "Compare Acme against our Pro plan" | GET /matrix | the comparison row | no |
| `pull_battlecard(competitor)` | "Pull up the battlecard for Acme" | GET /battlecard | headline + 3 bullets | no |
| `revenue_impact(competitor, match?)` | "What happens if we don't match Acme?" | GET /impact | at-risk $ + recommendation | no |
| `counter_play(competitor)` | "Run counter-play on Acme's price drop" | POST /counterplay, then POST /drafts/queue after confirmation | affected deals + drafts | **yes** (before queueing) |
| `whats_new()` | "Anything new?" / "Catch me up" | GET /brief | brief | no |
| `watch_for_changes(minutes?)` | "Let me know if anyone changes prices" | loops GET /changes/wait | first change found | no (background tool) |
| `mute_competitor(competitor, hours)` | "Mute Beta for a day" | POST /…/mute | confirmation | no |

`competitor` arguments accept a name or slug, fuzzy-matched by the MCP server against GET /competitors.

#### 7.2 WebSocket events (`/ws`; Person 1's hub, emitted by everyone's backend code via `events.emit(type, payload)`)
```ts
{ type: "competitor.updated", payload: CompetitorOut }
{ type: "check.started",      payload: { slug } }
{ type: "check.finished",     payload: { slug, changes: number, source, ms } }
{ type: "check.failed",       payload: { slug, error } }
{ type: "change.detected",    payload: ChangeOut }
{ type: "deals.at_risk",      payload: { slug, deal_ids: number[] } }
{ type: "drafts.updated",     payload: DraftOut[] }
{ type: "ui.focus",           payload: { view: "dashboard"|"battlecard"|"diff"|"impact"|"deals"|"matrix"|"brief",
                                         slug?: string, id?: number, source: "voiceos"|"ui" } }
{ type: "voice.command",      payload: { tool: string, text?: string, at: ISO } }  // for an on-screen "🎙 VoiceOS: pull_battlecard(Acme)" toast
```
The MCP server should call `POST /api/ui/focus` and emit `voice.command` (via `POST /api/ui/focus` with `view` plus a `tool` field. Person 1 accepts an optional `tool` field and emits both events) on every tool call.

### C.8. Python module interfaces (Person 1's routes call these; Persons 2 and 3 implement them)

```python
# backend/app/engine/__init__.py   (Person 2)
async def fetch_page(url: str) -> FetchResult            # {text, html, source, ms}
def extract_tiers(text: str, html: str) -> list[Tier]
async def check_competitor(session, competitor) -> list[Change]   # fetch → snapshot (dedupe) → diff → save changes → emit events
def diff_snapshots(prev: Snapshot, new: Snapshot, our_plans: list[OurPlan]) -> tuple[list[ChangeDraft], list[TextOp]]
def match_tier(tier: Tier, our_plans: list[OurPlan]) -> OurPlan | None
def score_severity(change: ChangeDraft, our_plans) -> str
def build_matrix(session) -> MatrixOut
async def start_watcher(app) / stop_watcher()            # background asyncio task

# backend/app/intel/__init__.py    (Person 3)
def battlecard(session, competitor) -> BattlecardOut
def impact(session, competitor, match: bool, churn_pct: float | None) -> ImpactOut
def flag_deals_at_risk(session, change: Change) -> list[int]      # engine calls this after high-severity changes
def counterplay(session, competitor, deal_ids: list[int] | None) -> list[Draft]
def summary(session, competitor_slug: str | None, since: datetime) -> SummaryOut
```
Person 1 ships **stubs** of both packages in the first 20 minutes, returning fixture data, so everything runs end to end immediately. Persons 2 and 3 then replace the stubs.

### C.9. Demo script (what everything is in service of)

Setup: the big screen shows the SignalGrid dashboard. A laptop runs VoiceOS. A second laptop shows the **demo-site admin** (Acme's pricing editor). Seeded: Acme (demo-site, live), "Beta" (a real public pricing page, or a second demo-site page), and 2 weeks of history snapshots.

1. "Who are we tracking?" → card shows Acme and Beta, and the dashboard matrix is visible.
2. "Let me know if anyone changes prices." → background watch starts.
3. A teammate on the admin laptop drops Acme Pro from $49 to $39 and hides a "$5/seat overage" line in the fine print.
4. Within ~15s: the alerts feed lights up red, there's a VoiceOS notch card ("Acme cut Pro 20% — now 20% under our Pro"), and the dashboard jumps to the redline diff showing the price **and** the hidden fine-print change.
5. Role-play: "prospect" says they're looking at Acme. The rep quietly says "Pull up the battlecard for Acme." → the battlecard overlay slides in, with 3 bullets and an objection handler mentioning the hidden overage.
6. "What happens if we don't match?" → the simulator opens: $X/month at risk, recommendation "partial".
7. "Run counter-play on Acme." → confirmation card listing 3 affected deals → confirm → drafts appear as queued in the Deals panel.
8. Close: "Competitors change prices in silence. SignalGrid noticed in 15 seconds, and the rep had the answer mid-call."

Fallback: every step must also work from the UI, and from a hidden debug panel (`Ctrl+Shift+D`), in case voice fails on stage.

### C.10. Git workflow & timeline

- Person 1 creates the repo, pushes the skeleton + stubs + fixtures to `main` by **T+20 min**. Everyone else clones and starts at once, using fixtures.
- Each agent works on branch `agent-<n>-<area>` and **only touches owned paths**. Commit small and often. Rebase on `main` before every merge. Merge to `main` via PR or fast-forward at each checkpoint.
- Never commit `.env` or keys.
- Checkpoints (everyone merges green work to `main`):
  - **12:30** — real fetch + diff for the demo-site; VoiceOS `list_competitors` works; dashboard renders from the real API.
  - **13:45** — the full demo script steps 1–5 work end to end.
  - **14:45** — steps 6–7 work, polish done, **feature freeze**.
  - **15:00–15:45** — rehearse 3×, record a backup video.
- Each agent's module must have a smoke test, runnable via `pytest backend/tests/test_<module>.py` (backend) or `npm run test` (web, optional).
- If you finish early, pick a stretch item **in your own area** first. Don't touch other agents' files.
