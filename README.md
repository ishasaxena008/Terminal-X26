# Watchdog

Watchdog helps independent business owners track local competitors in real time. It maps nearby businesses, compares menu and product prices side by side, explains why competitor scores change, and lets you point at any number and ask questions out loud or in chat. Watchdog never alters anything or contacts another business on its own—every decision stays in your hands.

## Features

- **Unified Website & Dashboard** — One persistent top navigation bar connects **About** (with hover dropdown links to *Mission*, *How it works*, *FAQ*, and *The team*), **Overview**, **Competitors**, and **Research**, plus **+ Add business**.
- **Automatic Competitor Discovery** — Set up your business by website, name, or address. Watchdog detects your business type (café, bakery, pizza shop, restaurant, grocery, salon, and more), finds your coordinates with OpenStreetMap (Nominatim → Photon), and searches for nearby competitors using the Overpass API.
- **Multiple Businesses** — Use **+ Add business** to manage and switch between more than one shop or location, automatically refreshing the menu items, price grid, threat scores, and timeline chart for each business.
- **Manual Competitor Tracking** — Use **+ Add competitor** on **Overview** or **Competitors** to track any specific business manually—even one outside auto-discovery or in a different field—with optional website, category, distance, and known prices.
- **Threat Scores & Context** — Competitors are ranked `0–100` (with a clickable **?** guide explaining Low, Medium, and High ranges), broken down by closeness, price gap, recent cuts, openings, and reviews, alongside a **Their menu: what changed** diff panel.
- **Price Grid & History Chart** — Side-by-side price comparison with color-coded legends (*green* = cheapest, *−%* = below you) and clickable rows that plot historical price steps on the timeline chart.
- **Built-in Voice Integration** — Works directly in your browser with no extra apps or downloads required:
  - **Point-and-Ask (Hold Space):** Point at any price cell, competitor card, or chart element, hold **Space**, and ask a question out loud. Watchdog locks onto the exact element under your cursor, highlights it with a **Captured** ring, and answers using your live tracked data.
  - **Assistant Voice Dictation:** Click the microphone inside the Assistant panel to speak your prices, competitor lookups, or pricing questions hands-free.
- **Missing-Data Outreach** — Side-by-side **Call** and **Email** buttons appear *only* where pricing data is unavailable online. **Email** opens an editable draft (nothing is sent without your click), and **Call** provides the outreach entry point (telephony is disabled in the standalone preview).

## Architecture

```mermaid
flowchart LR
  User[Owner: UI, Chat & Hold Space] --> Web[Watchdog Web App<br/>React + Vite + Tailwind]
  Web -->|Hover / Pointer Capture| Ask[Point-and-Ask Layer]
  Web -->|Category & Address| OSM[OpenStreetMap<br/>Nominatim · Photon · Overpass]
  Web -->|Standalone Mode| Mock[Browser State & Fixtures]
  Web -->|Live Mode REST + WS| API[FastAPI Backend]
  API --> Engine[Competitor Scraper & Diff Engine]
  Engine --> Sites[Public Competitor Websites]
  API --> Gemini[Optional Gemini API<br/>Google-Grounded Search & Q&A]
  API --> Mail[Optional Email Drafts<br/>SMTP / Brevo]
  Engine --> WS[Live WebSocket Events]
  WS --> Web
```

## Getting Started

### Standalone Frontend (Preview Mode)

By default, the web app runs standalone on port `3000` with live OpenStreetMap competitor discovery and built-in sample pricing data when no backend URL is configured.

```bash
npm install
npm run dev
```

Useful scripts:

```bash
npm run build   # Production build
npm run lint    # Type-safe lint check
npm run preview # Preview production build
```

### Live Backend & Real-Time Scraping

This repository includes a FastAPI backend (`backend/`) for real-time website scraping, scheduled rechecks, public email discovery, and Gemini-powered Google search lookups.

1. Copy `.env.example` to `.env` and configure the backend variables you need:

```env
GEMINI_API_KEY=
GEMINI_MODEL=gemini-3.5-flash-lite
LLM_TIMEOUT_SECONDS=10
SEED_DEMO=false
WATCHER_ENABLED=true
REAL_SITE_INTERVAL_SECONDS=1800
WATCH_INTERVAL_SECONDS=1800
CORS_ORIGINS=http://localhost:3000
```

Optional email sending (to send reviewed drafts directly instead of opening your mail app):

```env
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASSWORD=
MAIL_FROM=
BREVO_API_KEY=
```

2. Install and start the backend:

```bash
make install
make dev
```

3. Point the frontend at the running backend by setting:

```env
VITE_API_BASE=http://localhost:8000/api
VITE_WS_URL=ws://localhost:8000/ws
VITE_MOCK=0
```

*(You can also append `?mock=0` to the URL when testing against a local backend.)*

## Using Your Own Data

1. **Set up your business:** Click **Set up my business** on the **About** page (or **+ Add business** in the top bar) and enter your website, name, type, or street address.
2. **Add specific competitors:** Click **+ Add competitor** on **Overview** or **Competitors** to track any business manually—even outside your primary category.
3. **Talk to the Assistant:**
   - Update your prices: `"our latte is $4.75, cappuccino $4.50"`
   - Add a competitor by link: paste a competitor's website or menu URL
   - Research a business: `"research Pilot Coffee"`
   - Ask for advice: `"who is undercutting me?"` or `"should I raise my latte price?"`
   - Control the view: `"show me Daily Grind"` or `"go back"`
4. **Point and ask:** Hover over any cell or competitor card, hold **Space**, speak your question, and release to get an answer anchored to that exact element.
5. **Fill missing prices:** Where competitor data isn't available online, use the side-by-side **Call** and **Email** buttons to reach out directly.

## Project Structure

```text
web/          React 19 + Vite + Tailwind CSS v4 frontend (includes built-in voice integration)
backend/      FastAPI backend, OpenStreetMap discovery, scraper & WebSocket server
shared/       Shared sample fixtures and contracts
demo-sites/   Local sample storefront pages for scraping tests
```

## Troubleshooting

- **Voice input isn't starting:** Hold-to-ask and the Assistant microphone use the browser's Web Speech API (`SpeechRecognition`), which requires a Chromium-based browser (Chrome or Edge) and microphone permission.
- **No nearby businesses returned by OpenStreetMap:** Include a street address or city name when setting up your business. If OpenStreetMap is temporarily unavailable or sparse, Watchdog falls back to category-matched starter competitors and you can add locals via **+ Add competitor**.
- **API returns `401` in live mode:** Ensure `VITE_API_TOKEN` matches `API_TOKEN` in `.env`.
- **Competitor sites not updating:** Confirm `WATCHER_ENABLED=true`, `SEED_DEMO=false`, and `VITE_MOCK=0` are set and that `CORS_ORIGINS` allows your frontend URL.

## Team

Created by a team of undergrad students from **University of Waterloo** at the Terminal X 26 hackathon across six focused tracks.
