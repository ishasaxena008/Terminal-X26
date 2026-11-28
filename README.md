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
