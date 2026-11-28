# SignalGrid

SignalGrid is the analyst that listens: it watches local competitors, explains price changes, and lets a café owner point and talk through the response.

## Architecture

```mermaid
flowchart LR
  Mic[Opt-in browser listening] -->|final transcript only| API[FastAPI]
  API --> Listen[listen pipeline]
  Listen --> Gemini[Optional Google Gemini extraction]
  Listen --> Research[Persisted research card]
  API --> Engine[Competitor engine]
  Engine --> WS[WebSocket events]
  WS --> Web[Dashboard, timeline, alerts]
```

## Setup

Copy `.env.example` to `.env`. Person 1's shared LLM wrapper uses Google Gemini only:

```env
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
LLM_TIMEOUT_SECONDS=10
```

Install with `make install`, then run `make dev`. The browser sends final Web Speech API transcript chunks to `POST /api/mentions` only while the visible Listening pill is on. The backend stores extracted names and research cards, never transcript text.

## Using it with your own data

The first screen asks for **your website**. SignalGrid then:

1. Reads your site: name, address, type of business and any menu prices (schema.org data first, then page text).
2. Finds your location with OpenStreetMap (Nominatim, then Photon for fuzzy names). No website, or no address on it? Type your name and street address instead.
3. Looks up businesses of the same kind around you with the OpenStreetMap Overpass API (800 m, widening to 3 km), and adds the nearest 8 with their real distances.
4. Reads each competitor's website for prices, following a "Menu" link when the homepage has none. With a Gemini key, it also searches Google for prices at places that don't publish them, keeping only prices it found with a source.

5. For places with no prices anywhere, finds a public email (OpenStreetMap, mailto links, contact pages, Cloudflare-hidden addresses) and drafts a short, honest request. Nothing is sent until you review it and press **Send**. Add the account it sends from under **Email** in the top bar: your own address plus an app password (Gmail, Outlook, Yahoo and iCloud servers fill in automatically), or a free Brevo key. Saving only checks the login; the password stays in the local database. Without an account, **Open in my email app** still works. Paste their reply and the prices go into the grid.

No demo data is involved; **Home** (or the SignalGrid logo) returns to the dashboard with filters cleared; "← Change" in the top bar goes back to the setup screen with your current website filled in (and "Back" returns without changing anything); "Stop and edit" cancels a run partway. Then type into the box on the right:

- **Your prices:** “our latte is $4.75, cappuccino $4.50”. The grid compares every competitor against these.
- **A competitor's website:** paste the link (their menu page works best). SignalGrid reads their prices now and rechecks every 30 minutes.
- **Research:** “research Pilot Coffee”. Gemini searches Google and drops a card with what it found, with links.
- **Anything else:** “who is undercutting me?”, “should I raise my latte price?”. Gemini answers from your tracked data plus a Google search, and lists its sources.
- **The view:** “show me Daily Grind”, “go back”.

With no working `GEMINI_API_KEY`, answers come from your tracked prices only. Set `SEED_DEMO=true` and run `make reset` to get the hackathon demo cafés back.

## Demo

1. Start listening and say: “Apparently a new café called Pilot Coffee opened near Dundas Square.” Show the 🎧 mention card and then the research card; stop listening.
2. Press the Daily Grind scenario in the demo admin. Wait for the changed grid cell and alert. Say “Run the weekend promo”, then “Approve”.
3. Hover the Daily Grind latte and ask “Why did this drop?”
4. Say “Show me Daily Grind over the last month”, then “Go back”.
5. Ask “What changed overnight?” for the briefing.

Listening is opt-in and always visible. If Gemini or the network is unavailable, entity extraction uses a deterministic fallback and the card says when no verified public details were found. No location, price, news item, or threat score is invented. See [video/shotlist.md](./video/shotlist.md) for the one-minute recording plan.

## Troubleshooting

- If the browser does not expose SpeechRecognition, use the dashboard debug controls and label the video shot “re-enacted”.
- If the API returns 401, ensure `VITE_API_TOKEN` matches `API_TOKEN` in `.env`.
- For a presenter on another machine, use the LAN address rather than `localhost`; see [CONTRACT.md](./CONTRACT.md) for the named cloudflared tunnel setup.
