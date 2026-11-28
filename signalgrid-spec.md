# Build: "SignalGrid" — the analyst that listens

You are building a hackathon project end to end. We have ~4.5 hours, a 1-minute video submission, and (if selected) a live 5-minute pitch. Prioritize a working end-to-end loop first, then polish. Work in the milestone order below and don't move on until each milestone's check passes. Ask only when truly blocked (e.g. a missing API key); otherwise make sensible decisions and note them in README.md.

## The concept

**One-liner:** SignalGrid is an analyst that listens. Mention a competitor and it's already researching. It watches prices, news and reviews, calls businesses with no website, and tells you what to do — and you run the whole thing by pointing and talking.

**Who it's for:** small local businesses competing against chains and each other — a café, a bakery, a bike shop, a salon. They can't afford Crayon/Klue or an analyst, and don't have time to check competitors every week.

**Demo persona:** Priya runs a small café near Toronto Metropolitan University. Competitors: two indie cafés, Starbucks (public company), and a bakery with no website.

### What makes it different from Visualping / Prisync / Crayon
1. **It listens and researches on its own.** Mention a company or product in passing — in something you dictate, or during a planning chat with listen mode on — and SignalGrid researches it in the background and drops a card a minute later. Every other tool waits for you to ask.
2. **Point and ask.** Hover over anything on the dashboard — a price spike, a competitor, an earnings marker — and say "why did this happen?" SignalGrid knows exactly what "this" is.
3. **Connects the dots.** Prices, news, reviews, hiring, and (for public competitors) stock moves and earnings, tied together: "Daily Grind cut prices the week a new café opened 300m away."
4. **Threat score per competitor**, with a one-line reason.
5. **It calls for prices that aren't online** (always saying it's an AI).
6. **From alert to action.** Every alert comes with 2–3 suggested responses; pick one by voice, it drafts it, and waits for your OK.
7. **Voice runs the whole dashboard** — "show me Daily Grind over the last month", "compare these two", "go back". No mouse clicks needed.

### Honesty / safety rules (non-negotiable)
- Every phone call starts with: "Hi, I'm an AI assistant calling to ask about your prices for a local business owner." Never pretend to be a human customer. Calls only to `CALL_ALLOWLIST`; teammates play competitors in rehearsals and the video.
- **Listen mode is opt-in and visible:** a clear "Listening" indicator whenever it's on; one click/voice command to turn off; transcripts are processed for company/product names and then discarded (only the extracted names and the research are kept). In the pitch, say that anyone else in the room should know it's on.
- **Stocks are context, never advice.** Show stock moves and earnings for public competitors as signals about their likely behaviour. Never suggest buying, selling, or holding any stock. If asked, say it doesn't give investment advice.
- Respect robots.txt / site terms; public pages only.
- Nothing is published or changed without explicit approval.

## Architecture (one monorepo)

```
/backend     Python FastAPI: competitors, scraping, news, signals, change detection, threat score,
             insights, actions, listening/entity research, hover context, phone calls, websocket events
/web         React (Vite + TypeScript + Tailwind) dashboard
/voiceos     VoiceOS integration: manifest + MCP server whose tools call /backend
/demo-sites  2 small static "competitor" sites we control, clearly labelled DEMO, to change prices on camera
docker-compose.yml, .env.example, README.md
```

### 1. /backend
- **Data model (SQLite is fine):** `competitors` (name, url, phone, type: web | phone-only, public ticker?), `watches`, `snapshots` (text + extracted items + screenshot + timestamp), `items` (product, price, size, unit, competitor, source: web | phone), `changes` (type, before, after, severity, detected_at), `news` (competitor, headline, source, url, published_at, summary), `signals` (type: news | review | hiring | stock | earnings, competitor, value, detected_at), `threat_scores` (competitor, score 0–100, reason, updated_at), `insights`, `actions` (suggested | drafted | awaiting_approval | approved | dismissed), `calls`, `mentions` (entity, source: dictation | listen, first_seen), `research_cards`.
- **Scraping:** **Nimble** (sponsor) for pages, search, news and reviews; Playwright fallback. Check Nimble's current docs; don't guess the API.
- **Extraction:** Claude (check current Anthropic docs for the model name) with a strict JSON schema: `[{product, price, size, unit, notes}]` + `fees` + `policies`. Normalize sizes for per-oz comparison.
- **Change detection:** price up/down, new/removed items, **shrinkflation** (same price, smaller size), new fees, policy changes. Severity per change.
- **News + signals:**
  - Every 5 min (demo: on demand), pull recent news, local Reddit mentions, Google review summaries, and competitors' public Instagram posts (promos, new items, openings) for each competitor via Nimble.
  - Hiring: careers page / job boards → one-line "what this might mean".
  - Stocks/earnings for public competitors (e.g. Starbucks): latest price move and next/last earnings date from a free market-data API. Context only.
- **Connecting the dots:** whenever a change or signal lands, ask Claude to look at that competitor's recent changes + news + signals (last 14 days) and write at most one "connection" sentence if there's a real link, with sources. If there's no clear link, write nothing. Never invent causes.
- **Threat score:** per competitor, 0–100 from: price gap vs us, recent price moves toward us, distance/new locations, review trend, hiring/expansion, news. Recompute on every signal. One-line reason ("Threat ↑: new location 400m away, prices 8% below you"). Keep the formula simple and explainable; document it in the README.
- **Listening → research (the headline feature):**
  - `POST /mentions {text, source}` accepts text from two sources:
    1. **Dictation:** whatever I dictate through VoiceOS. Check the VoiceOS docs for whether an integration can receive dictated text or transcripts (hooks, events, or a tool VoiceOS can call with context). If it can, wire it up so every dictation is sent here. Note what you found in the README.
    2. **Listen mode:** the web app captures mic audio only while listen mode is on, transcribes it (browser speech recognition or a speech-to-text API), and sends chunks here.
  - Claude extracts company/product names relevant to a café business. Ignore people's names and unrelated chatter. De-duplicate against existing competitors and recent mentions.
  - For each new entity: research in the background (Nimble search + news + menu/prices if found) → a `research_card`: who they are, location/distance, prices found, recent news, threat score, and "Track them?" action. Emit `mention_detected` immediately and `research_ready` when done (target < 60s).
- **Hover context (point and ask):**
  - `POST /context {element}` — the dashboard posts whatever is under the pointer on hover (debounced ~150ms): `{kind: price_cell | chart_point | competitor_card | news_marker | earnings_marker | alert, competitor, product?, date?, value?, label}`. Keep the latest per session plus the previous one (for "compare these").
  - Every voice question (`/ask`, and the `compare`/`call` tools) automatically gets the current hover context attached. The prompt tells Claude that "this", "here", "that" refer to it.
  - Responses include `anchor` (the element id) so the UI can show the answer next to the pointer.
- **Dashboard control by voice:** `POST /ui {command}` → the backend turns it into a structured UI action (`{action: filter | zoom | compare | open | back | fullscreen | highlight, params}`) using Claude with a fixed schema, and emits `ui_action` on the websocket. The dashboard executes it.
- **Insights + actions:** each meaningful change → plain-English alert + 2–3 suggested actions (match / promo / hold) → on selection a draft (new price in `our_menu`, promo post + email) → `awaiting_approval` → `/approve`.
- **Ask the analyst:** `POST /ask {question}` → answer only from tracked data + hover context, citing which change/news/signal each claim comes from. Say "I don't have data on that" rather than guessing.
- **Morning briefing:** `GET /briefing` → 3–5 spoken-style sentences on the last 24h, including threat score changes.
- **Phone calls:** hosted voice-agent platform with outbound calling (Vapi, Retell, or Twilio + realtime voice — whichever works fastest; check docs). Always requires approval. Discloses it's an AI, asks the questions, hangs up; 2-min timeout. Transcript → same extraction schema → items with `source: phone` + 📞. Events: `call_started`, `call_transcript`, `call_ended`.
- **REST** (all require `Authorization: Bearer $API_TOKEN`): `GET/POST /competitors`, `POST /watches`, `POST /scan/{id}`, `GET /prices`, `GET /changes`, `GET /news`, `GET /signals`, `GET /threats`, `GET /insights`, `POST /actions/{id}/select`, `POST /approve`, `POST /deny`, `POST /ask`, `POST /context`, `POST /ui`, `POST /mentions`, `GET /research`, `POST /listen {on: bool}`, `GET /briefing`, `POST /calls`, `POST /reset`.
- **Websocket `/events`:** `scan_started`, `change_detected`, `news`, `signal`, `threat_updated`, `connection` (dot-connecting sentence), `insight`, `action_suggested`, `awaiting_approval`, `mention_detected`, `research_ready`, `answer` (with anchor), `ui_action`, `listening` (on/off), `call_started`, `call_transcript`, `call_ended`, `speak`, `error`.

### 2. /web — the dashboard (React + Vite + TS + Tailwind)
This is what judges stare at. Polished product. Dark theme, one strong accent, Inter or Geist, Framer Motion.
- **Top bar:** "SignalGrid · Priya's Café", "Watching 5 competitors · last scan 12s ago", and a **Listening pill** (off / on with a pulsing red dot + live caption of the last few words).
- **Threat strip:** one card per competitor with name, threat score (big number + ↑/↓), one-line reason, small sparkline.
- **Price grid:** rows = products, columns = us + competitors. Cheapest highlighted. Changed cells flash with ↑/↓ and the old price struck through. 📞 badge for phone-sourced prices.
- **Timeline chart:** price lines per competitor over time with markers for news 📰, hiring 💼, earnings 📈, new locations 📍. Hovering a point shows a small tooltip.
- **Alert feed:** change cards with alert text, severity, connection sentence if any, and action chips. Research cards from listening slide in here with a "🎧 You mentioned…" label.
- **Point and ask:** every price cell, chart point, marker, competitor card and alert posts hover context. While a question about it is being answered, the hovered element gets a soft highlight ring; the answer appears as a speech-bubble card anchored next to it, with source chips. When two items have been hovered for "compare these", both get rings.
- **Voice-driven UI:** execute `ui_action` events — filter to a competitor, zoom a time range, open a compare view, full-screen a panel, go back — with smooth transitions. Show a brief toast of what was understood ("Showing Daily Grind · last 30 days").
- **What-changed slider:** before/after screenshot slider of a competitor page with the changed region highlighted.
- **Call panel:** competitor, timer, waveform, live transcript; collapses into a feed card with the extracted prices.
- **Approval card:** amber, answered by voice.
- **Listen mode:** mic capture only while on; uses browser speech recognition (or streams to a speech-to-text API) and posts text to `/mentions`. Clear visual indicator; turns off on tab close.
- **Spoken updates:** `speak` events via browser SpeechSynthesis; queued, never overlapping.
- Hidden debug panel (`Ctrl+Shift+D`): text box for ask/ui/mention commands, approve/deny, force scan, toggle listen, reset, mute.

### 3. /voiceos — the VoiceOS integration
- **First read the docs and follow them exactly** (developer preview):
  - https://docs.voiceos.com/
  - https://docs.voiceos.com/integrations/how-it-works.md
  - https://docs.voiceos.com/integrations/build-with-code.md
  - https://docs.voiceos.com/integrations/tools.md
  - https://docs.voiceos.com/integrations/intents.md
  - https://docs.voiceos.com/integrations/result-cards.md
  - https://docs.voiceos.com/integrations/confirmations.md
  - https://docs.voiceos.com/integrations/setup-fields.md
  - https://docs.voiceos.com/integrations/testing.md
  - https://docs.voiceos.com/integrations/reference/manifest.md
- Find out and note in the README: (a) whether integrations can receive dictated text/transcripts (for listening), (b) whether VoiceOS passes on-screen / pointer / point-and-ask context to tools (if yes, also use it so point-and-ask works on any website, e.g. hovering a competitor's own menu and saying "track this").
- Setup fields: `API_URL`, `API_TOKEN`.
- Tools:
  - `ask(question)`: "Why did this drop?" / "Should I worry about them?" (hover context attached by the backend).
  - `show(command)`: "Show me Daily Grind over the last month" / "Compare these two" / "Go back" / "Full screen the chart" → `/ui`.
  - `watch(url?, what?)`: "Keep an eye on this."
  - `research(name)`: "Look into the new café on Church Street."
  - `listen(on)`: "Start listening" / "Stop listening."
  - `briefing()`: "What changed overnight?"
  - `call(competitor?, questions?)`: "Call them and check this price."
  - `respond(option)`: "Run the weekend promo." / "Match it." / "Hold."
  - `approve()` / `deny()`.
- Native VoiceOS confirmations for `call` and approvals if supported. Read-only tools (`ask`, `show`, `briefing`, `research`) skip confirmation. Fast intents for show/back, briefing, approve/deny if supported.
- Result cards: title, one-line answer, small table/thumbnail where supported.

### 4. /demo-sites
- Two tiny static competitor sites ("Bean There Café", "Daily Grind"), 6–8 menu items each, "DEMO SITE" in the footer. `scripts/change_price.py` edits a price/size/fee to trigger changes on camera.
- One phone-only competitor (Joe's Bakery) — reached only by call (a teammate's phone).
- Starbucks is tracked from real public data (news, stock/earnings) — no scraping of their site needed for the demo.

## Milestones (in order, verify each)
1. **Scrape + extract (40 min).** Demo sites up; `/scan` extracts a correct price table. *Check:* 6+ items per demo site.
2. **Changes + insights + actions (40 min).** Edit a price → alert + 3 actions within 60s. Shrinkflation test too.
3. **Dashboard core (60 min, parallel from the start against mock events).** Threat strip, grid, timeline, feed, approval card, spoken updates.
4. **VoiceOS + point and ask (50 min).** Hover a price drop + "why did this happen?" → anchored answer with sources. "Show me Daily Grind over the last month" → UI updates. *Check:* docs' testing guide + `voiceos/test_tools.(ts|py)` calling each tool directly, including a test that posts hover context then asks "why did this drop?".
5. **Listening → research (50 min, parallel from the start).** With listen mode on, say "apparently a new café called Pilot Coffee opened near Dundas Square" → `mention_detected` immediately, research card within 60s. Also wire dictation if VoiceOS supports it.
6. **News + signals + threat score + connections (45 min, parallel).** News and Starbucks earnings markers on the timeline; threat scores with reasons; at least one correct connection sentence.
7. **Phone calls (60 min, parallel from the start).** Approval → teammate's phone rings → AI discloses → quote lands in the grid with 📞. Non-allowlisted number refused.
8. **Polish + video (remaining).** What-changed slider, briefing, `/reset`, rehearse, record.

## Team split (6 people)
| Person | Owns |
|---|---|
| 1 | Demo sites, Nimble/Playwright scraping, extraction, change detection |
| 2 | Insights, actions, ask-the-analyst, hover context, `/ui` command parsing, briefing |
| 3 | VoiceOS integration (all tools, intents, confirmations, dictation hook research) |
| 4 | Dashboard UI (mock events first): grid, timeline, point-and-ask bubbles, voice-driven UI, animations |
| 5 | Listening → research pipeline + news/signals/threat score/connections |
| 6 | Phone calls, then the video + pitch |

## 1-minute video
- **0–4s hook:** "What if your dashboard could hear you?" — split shot of Priya talking at the counter and the dashboard reacting.
- **4–14s listening:** Priya says to a coworker, "apparently a new café opened by Dundas Square." 🎧 card slides in: who they are, prices, threat score.
- **14–26s point and ask:** cursor hovers a price drop on the chart → "why did this happen?" → answer bubble pops up next to the cursor: "Daily Grind cut prices the day the new café opened."
- **26–38s phone:** "Call Joe's Bakery and check their croissant price" → teammate's phone rings, AI introduces itself as an AI, price lands in the grid with 📞.
- **38–48s action:** alert → "run the weekend promo" → approval → "yes" → menu updated.
- **48–55s voice UI montage:** "Show me Starbucks over the last month" → earnings marker → "what does this mean for me?" → "expect promos within 2 weeks."
- **55–60s end card:** "SignalGrid — the analyst that listens."
- Captions throughout; demo sites labelled; footage can be sped up (label it). Show the Listening indicator clearly whenever listen mode is on.

## Live pitch (5 min, if selected)
1. Priya's problem (30s).
2. Turn on listen mode; casually mention a new competitor while talking to the judges → research card appears mid-pitch (45s). This is the wow moment — rehearse it.
3. Live price change on a demo site → alert with connection → "match it" vs "promo" → approval (1 min).
4. Point and ask on the chart: "why did this happen?", then "compare these" across two points (45s).
5. Live phone call to a teammate for a quote (1 min).
6. "Show me Starbucks over the last month" → earnings marker → "what does this mean for me?" (30s).
7. Close: "Big companies pay analysts to do this. SignalGrid gives every small business one — that listens, points where you point, and even picks up the phone." (15s)

## Stretch goals
- **Finds new competitors on its own** from maps/news/openings nearby.
- **Weekly strategy call:** SignalGrid calls *you* for 2 minutes with what changed and what it would do.
- Shopify/Square integration so approved price changes go live.

## Deployment
- `docker compose up` on one VM (Hetzner or Fly.io); document local too. Backend reachable from the presenter's Mac (HTTPS or cloudflared tunnel, steps in README). The dashboard needs HTTPS (or localhost) for mic access in listen mode.
- `.env.example`: `ANTHROPIC_API_KEY`, model name, `API_TOKEN`, `API_URL`, `NIMBLE_API_KEY`, market-data API key, speech-to-text key (if not using browser recognition), phone platform key + caller number, `CALL_ALLOWLIST`.

## Quality bar
- Must work live. If behind, cut in this order: what-changed slider → hiring signal → morning briefing → stock/earnings → phone calls. **Never cut** listening → research, point and ask, the price grid with change alerts, alert → action → approval, or voice-driven dashboard control.
- Graceful errors: clear error card in the UI, spoken "Something went wrong — …", and a VoiceOS card saying what failed.
- Secrets out of the repo.
- README: pitch, architecture diagram (Mermaid), setup, demo script, "how it differs from Visualping/Prisync/Crayon", honesty/safety rules, threat-score formula, what the VoiceOS docs did/didn't support, troubleshooting.

Start by reading the VoiceOS and Nimble docs, then give me a 10-line plan, then start milestone 1.
