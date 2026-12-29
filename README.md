# Watchdog

**Track local competitors, spot price changes, and ask questions about your pricing—by text or voice.**

Built for independent business owners who don't have time to check competitor websites every morning. Watchdog finds nearby shops, compares prices side by side, explains who poses the biggest threat, and never changes anything or messages anyone without your approval.

## What It Does

```mermaid
flowchart LR
  Input[Add business, hold Space, or chat] --> App[Watchdog App<br/>FastAPI / Browser Preview]
  App --> Voice[Built-in voice & Assistant]
  Voice --> Gemini[Optional Google Gemini]
  Voice --> Advice[Research cards & pricing advice]
  App --> Engine[Competitor Engine<br/>OpenStreetMap + live scraper]
  Engine --> Outreach[Call / Email drafts<br/>only if prices are missing]
  Engine --> WS[Live updates]
  WS --> Web[Price grid, threat scores 0–100,<br/>timeline & what changed]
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

1. **Web:**          React 19 + Vite + Tailwind CSS v4 frontend (includes built-in voice integration)
2. **Backend:**     FastAPI backend, OpenStreetMap discovery, scraper & WebSocket server
3. **Shared:**       Shared sample fixtures and contracts
4. **Demo-sites:**   Local sample storefront pages for scraping tests

## Team

Created by a team of 6 undergrad students from **University of Waterloo** at the Terminal X26 hackathon.

> [!NOTE]
> **Live Demo:** [View the deployed app here](https://terminal-x26.onrender.com/#overview)
>
> For a quick overview, explore the **built-in sample data** first. Adding a custom business triggers live OpenStreetMap discovery, real-time website scraping, and API lookups on the fly, which can take a bit of time to finish (and the Render server may take ~30–60 seconds to wake up on the first visit).
