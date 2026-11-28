# Build: "Second User" — a real AI desktop controlled only by voice (VoiceOS)

You are building a hackathon project end to end. We have ~5.5 hours and a live 5-minute demo at 4pm. Prioritize a working end-to-end loop first, then polish. Work in the milestone order below, and do not move on until each milestone's check passes. Ask me only when you are truly blocked (e.g. a missing API key); otherwise make sensible decisions and note them in README.md.

## The concept

Like macOS fast user switching, but the second user is an AI. It has its own **real Linux desktop** running in the cloud, with exactly three apps: **a web browser, a notes app, and a calendar**. The AI is controlled **only through VoiceOS** (a voice assistant for Mac/Windows that supports custom integrations via a manifest + MCP server). A web app on a second monitor shows the AI's desktop live (view-only), with a streaming log of what it's thinking and doing. I keep working on my own laptop while the AI works in parallel.

## Architecture (4 parts, one monorepo)

```
/desktop      Docker image: real Linux desktop + 3 apps + VNC/noVNC
/agent        Python FastAPI service: task queue + Claude computer-use loop + websocket events
/web          React (Vite + TypeScript + Tailwind) second-screen UI
/voiceos      VoiceOS integration: manifest + MCP server whose tools call /agent
docker-compose.yml, .env.example, README.md
```

### 1. /desktop — the real desktop
- Base it on Anthropic's computer-use reference container: https://github.com/anthropics/anthropic-quickstarts/tree/main/computer-use-demo . Read its README and Dockerfile first and reuse as much as possible (Xvfb, window manager, VNC, noVNC, xdotool, screenshot tooling).
- Apps: Firefox (or Chromium), **Mousepad** (or gedit) for notes, **GNOME Calendar** for the calendar. If GNOME Calendar won't install or run cleanly in the container within ~20 minutes, switch to **Thunderbird's calendar** and note it in the README.
- Strip the desktop down: only these 3 apps in the menu/dock/taskbar. Clean dark wallpaper, large fonts (judges watch from across the room), screen resolution 1280x800 (or whatever the reference recommends for computer use, as long as it's consistent).
- Seed realistic data: a few calendar events this week and 2–3 existing notes in `~/Notes/*.md`, so it looks like someone's real desktop.
- Expose noVNC so the web UI can embed it **view-only**. Protect VNC with a password from env.

### 2. /agent — the brain (FastAPI, Python)
- A computer-use agent loop using the Anthropic API (Claude with the computer-use tool, plus bash/text-editor tools if helpful). Reuse the loop from the reference repo where possible. Check the current Anthropic docs for the correct model name and computer-use tool version; don't guess.
- System prompt: the AI is "the second user" on this desktop. It may ONLY use the browser, notes app and calendar. Include a short how-to for each app (how to create a calendar event, how to create/save a note to `~/Notes`, how to open a URL). Tell it to work efficiently in few steps, and to narrate each step in one short sentence.
- Task model: one active task at a time plus a queue. States: `idle | working | awaiting_approval | done | stopped | error`.
- **Risky-action confirmation:** before any action that sends, submits, deletes, books, or purchases, the agent must pause, set state `awaiting_approval`, and describe what it wants to do. It continues only after `/approve`, or abandons after `/deny`.
- **Redirect:** a new instruction mid-task is injected into the running conversation as a user message at the next step boundary ("New instruction from the user: ...") and the agent adapts without restarting.
- **Stop:** halts at the next step boundary, immediately.
- REST endpoints (all require `Authorization: Bearer $AGENT_TOKEN`):
  - `POST /tasks {instruction, context?}` → task id (context = optional text the user pointed at)
  - `GET /status` → state, current task, current step narration, step count, elapsed time
  - `POST /redirect {instruction}`
  - `POST /stop`
  - `GET /look` → latest screenshot (base64 PNG) + a one-sentence description of what's on screen
  - `POST /approve`, `POST /deny`
  - `GET /tasks` → history with results and final screenshot
  - `GET /files/{name}` → download a file the agent saved (e.g. a note)
- Websocket `/events` streams every event as JSON: `task_started`, `thought`, `action` (type + coordinates for clicks, text for typing), `screenshot` (thumbnail), `awaiting_approval`, `redirected`, `task_done` (with a short result summary), `stopped`, `error`.
- When a task finishes, the agent writes a 1–2 sentence result summary (e.g. "Booked lunch Friday 1pm at Kinton Ramen, note saved").

### 3. /web — the second-screen "AI desk" (React + Vite + TS + Tailwind)
This is what judges stare at. Make it look like a polished product, not a hackathon page.
- Full-screen layout designed for a 1080p projector/monitor:
  - **Top bar, styled like an OS login session:** AI avatar + name ("Atlas"), "Logged in as AI · second user", a session timer, a live status pill (idle / working / awaiting approval / done) with color and a subtle pulse while working.
  - **Main area:** the live desktop via embedded noVNC, **view-only** (no keyboard/mouse input passes through). When working, add a soft animated glowing border. Overlay a brief ripple at each click coordinate from `action` events, and a small "typing…" label for type actions, so viewers can follow the AI.
  - **Right panel:** the streaming action log. Each step is a row with an icon (browser / notes / calendar / think / approve), its one-line narration, and the time. Redirects show as a highlighted "↺ New instruction: …" row. Awaiting approval shows a prominent amber card ("Waiting for your OK: Create event 'Lunch at Kinton', Fri 1pm") that is clearly answered by voice.
  - **Bottom strip:** task history cards (instruction, result, final screenshot thumbnail, duration).
- Smooth animations (Framer Motion is fine), dark theme, one strong accent color, good typography (e.g. Inter or Geist). No placeholder lorem ipsum anywhere.
- Auto-reconnects to the websocket. Shows a clear "Desktop offline" state if noVNC or the agent is down.
- No buttons that control the AI: control is voice-only. Exception: a hidden debug panel (toggle with `Ctrl+Shift+D`) with a text box that POSTs to `/tasks`, for testing and as an emergency demo fallback. It's hidden by default.

### 4. /voiceos — the VoiceOS integration
- **First, read the VoiceOS integration docs and follow them exactly** (the SDK is in developer preview, so the docs are the source of truth, not assumptions):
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
- Build the integration folder (manifest + MCP server) per those docs. Use setup fields for `AGENT_URL` and `AGENT_TOKEN`.
- Tools (each calls the /agent API):
  - `delegate(instruction, context?)`: "Go find a ramen place near TMU and book lunch Friday at 1." If VoiceOS provides point-and-ask / on-screen context to tools, pass it as `context` so "take this over" works. Find out from the docs and note what you found.
  - `status()`: "What are you doing?" → result card with the current step + elapsed time.
  - `redirect(instruction)`: "Actually make it Thursday."
  - `stop()`: "Stop."
  - `look()`: "What's on your screen?" → result card with the screenshot + description.
  - `approve()` / `deny()`: answers a pending confirmation.
  - `history()`: "What did you do today?" → card listing finished tasks.
- Result cards: show task results nicely (title, one-line summary, thumbnail where supported).
- If VoiceOS supports a native confirmation flow, use it for actions the agent flags as risky, so approval happens in VoiceOS's own UI. Otherwise rely on `approve()` / `deny()`.
- Add fast intents for the most common commands (status, stop, approve) if the docs support it.
- Read-only tools (`status`, `look`, `history`) must skip confirmation.

## Milestones (in order, verify each)

1. **Desktop up (target: 45 min).** `docker compose up` runs the desktop. noVNC is reachable in a browser, and the 3 apps launch. *Check:* screenshot via the agent's screenshot tool works.
2. **Agent loop (target: +60 min).** `POST /tasks` with "open the notes app and write 'hello from the second user', then save it" works end to end, and events stream on the websocket. *Check:* a test script that runs this task and asserts the file exists in `~/Notes`.
3. **VoiceOS integration (target: +45 min).** The integration loads in VoiceOS, and saying "tell my AI to open the calendar" hits `/tasks`. *Check:* follow the docs' testing guide. Also provide a small CLI script (`voiceos/test_tools.ts` or `.py`) that calls each MCP tool directly, so we can test without speaking.
4. **Web UI (target: +60 min, can be built in parallel against mock websocket events).** All panels working with live data.
5. **Redirect, stop, approval (target: +45 min).** *Check:* scripted test where a task is redirected mid-run, and a calendar booking pauses for approval.
6. **Demo hardening (remaining time).**
   - Rehearse and tune the system prompt for this exact chained task until it succeeds reliably: *"Find a good ramen place near Toronto Metropolitan University, add lunch there to my calendar Friday at 1pm, and write a note with the address and what to order."*
   - Also tune: "What's on my calendar this week?" (look + summarize) and the mid-task redirect "actually make it Thursday."
   - Pre-warm: the agent starts with the desktop in a clean, known state (apps closed, browser on a blank page). Add a `POST /reset` endpoint to restore it between rehearsals.
   - Add basic timing logs, so we know how long each step takes.

## Deployment

- Everything runs via `docker compose up` on one Linux VM (Hetzner or Fly.io). Document both: running locally on a laptop with Docker, and on a VM. The web UI and agent must be reachable from the presenter's Mac where VoiceOS runs (the agent behind HTTPS, or a tunnel like cloudflared, with steps written in the README).
- `.env.example` with: `ANTHROPIC_API_KEY`, `AGENT_TOKEN`, `VNC_PASSWORD`, `AGENT_URL`, model name.

## Quality bar

- It must actually work live. Prefer fewer, rock-solid features over many fragile ones.
- Handle errors gracefully: if the agent fails, the UI shows a clear error row and the VoiceOS card says what went wrong.
- Keep secrets out of the repo.
- The README gets: a one-paragraph pitch, an architecture diagram (ASCII or Mermaid), setup steps, the demo script (exact voice commands in order), and troubleshooting.

Start by reading the VoiceOS docs and the computer-use reference repo, then give me a 10-line plan, then start building milestone 1.
