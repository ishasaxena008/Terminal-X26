# Build: "Atlas — your second user, living on the web"

You are building a hackathon project end to end. We have ~5 hours and a live 5-minute demo at 4pm. Get a working end-to-end loop first, then polish. Work in the milestone order below, and don't move on until each milestone's check passes. Ask me only when you're truly blocked; otherwise decide sensibly and note decisions in README.md.

## The concept

Fast user switching, but the second user is an AI that lives on the web.

1. I open a web page and click **"Log in as Atlas."** The page boots a **real Linux virtual desktop** (a container) and shows it full-page in the browser, like a dumb terminal into the AI's machine.
2. While I'm logged in, I control Atlas **only through VoiceOS** (a voice assistant on my Mac with custom integrations via a manifest + MCP server). I talk freely: "search for…", "make a note…", "add … to my calendar", "what's on my calendar?" Atlas does it visibly on its desktop: the browser searches, the notes app types, the calendar updates.
3. When I click **"Log out,"** everything is saved: notes, calendar, browser history and bookmarks, and a log of everything we did. The desktop shuts down.
4. Next time I log in, the same machine comes back exactly as I left it, and Atlas **has context**: "Welcome back. Last time you looked up ramen near TMU and booked lunch Thursday." I can ask "what did we do last time?", "what was that restaurant?", "remember that I prefer spicy food". The context builds up across sessions.

**Hard constraint: no Anthropic / OpenAI / Gemini API keys and no external LLM in our code.** VoiceOS's own agent is the brain: it decides which of our tools to call, and reasons over the text they return. Our code only performs deterministic actions on the desktop and stores and retrieves data.

## First: read the VoiceOS docs (source of truth; the SDK is in developer preview)

Read all of these before writing code, and follow them exactly:
- https://docs.voiceos.com/
- https://docs.voiceos.com/integrations/how-it-works.md
- https://docs.voiceos.com/integrations/build-with-code.md
- https://docs.voiceos.com/integrations/tools.md
- https://docs.voiceos.com/integrations/intents.md
- https://docs.voiceos.com/integrations/result-cards.md
- https://docs.voiceos.com/integrations/confirmations.md
- https://docs.voiceos.com/integrations/setup-fields.md
- https://docs.voiceos.com/integrations/widgets.md
- https://docs.voiceos.com/integrations/testing.md
- https://docs.voiceos.com/integrations/reference/manifest.md
- https://docs.voiceos.com/integrations/reference/limits.md

Design constraints from the docs (verify each):
- An integration = `voiceos.integration.json` + a standard MCP server. The VoiceOS agent picks tools from their `description`, so write descriptions as routing rules phrased the way people speak.
- Runtimes: `local-mcp` (stdio on the Mac) or `remote-mcp` (a Streamable-HTTP server we host). **Prefer `remote-mcp` hosted with our backend.** Fall back to `local-mcp` calling our backend over HTTPS.
- Egress only to domains listed in the manifest.
- Tool results are JSON text the model reads, plus natively rendered cards. Don't rely on the model seeing images: **always return text it can reason over.**
- Sync tools must return well under 30s (use ~8s fetch timeouts). Longer work uses `execution.mode: "background"` plus the `background` permission, and the handler must await completion.
- Acting tools can show a `confirmation` card before running. Read-only tools skip it.
- It's undocumented whether the agent chains several tools in one turn. **Test this in milestone 3** and record the result. Every tool must be useful on its own.

## Architecture (one monorepo, docker compose)

```
/desktop     Docker image for Atlas's machine: Linux desktop + Firefox + notes + calendar + VNC/noVNC
/backend     Node/TS (or Python) service:
               - session manager (start/stop the desktop container, persistent volume)
               - bridge (deterministic desktop actions via xdotool/wmctrl/app files)
               - memory store (SQLite: activity log, facts, full-text search)
               - websocket events
               - remote MCP server for VoiceOS (same process or a sibling service)
/voiceos     VoiceOS integration folder: manifest (+ local-mcp fallback server if needed)
/web         React (Vite + TS + Tailwind): login screen, full-page desktop, overlays, logout
```

### 1. /desktop — Atlas's machine
- Ubuntu + a lightweight desktop (XFCE) on Xvfb + x11vnc + noVNC. Borrow the desktop/VNC setup from https://github.com/anthropics/anthropic-quickstarts/tree/main/computer-use-demo (desktop parts only, no agent or API usage).
- Apps (only these, in a clean dock): **Firefox**, **Mousepad** for notes (`~/Notes/*.md`), and a **calendar**. Try GNOME Calendar backed by a local `.ics` the backend can write and that refreshes live. If live refresh isn't reliable within ~30 minutes, ship a **calendar app we fully control**: a local web app served inside the container, opened in its own app-style Firefox window titled "Calendar" (week view, today highlight, event chips, an animation for new or moved events). Record the choice.
- **Persistence:** Atlas's whole home directory (`/home/atlas`: Firefox profile with history and bookmarks, notes, calendar data) lives on a **named Docker volume per user**, so logging out and back in restores the machine exactly.
- Dark wallpaper with an "Atlas" mark, large fonts, fixed resolution (1280x800), fixed window positions.
- noVNC **view-only** (VoiceOS is the only input). VNC password per session.

### 2. /backend

**Session manager**
- `POST /session/login` → starts (or resumes) the desktop container for the user, attached to their volume. Waits until the desktop is ready and returns `{sessionId, vncUrl, welcome}`. `welcome` is a deterministic summary built from the memory store: last session date, what was done (counts and the top items), upcoming calendar events.
- `POST /session/logout` → flushes everything (make Firefox and Mousepad save, sync files), writes a session-summary record to memory, stops the container, keeps the volume. Returns the session recap: duration, searches made, notes written, events added, pages visited.
- `GET /session` → current state (`logged_out | booting | active | saving`).
- Use the Docker API (dockerode or the docker SDK) to manage the container. Hide boot time behind a good loading screen. Pre-pull the image.
- Single user ("me") is enough for the demo. Structure the code so each user maps to their own container and volume, and document multi-user as next steps.

**Bridge (deterministic, visible actions; no LLM)**
Every action happens **on screen**: the window comes to the front, text is typed with a human-like delay (`xdotool type --delay 15`), and the mouse moves to targets. Use a mutex so actions never overlap.
- Browser: `open(url)`. `search(query)` opens the search visibly and, in parallel, fetches DuckDuckGo HTML results server-side, returning the top ~6 as `{title, url, snippet}`. `read(url)` opens the page visibly and returns cleaned main text (readability extraction, ~4k chars). `history(query?)` reads the Firefox profile's history.
- Calendar: list events by range (and show that range on screen), create, move, delete. New or changed events are visibly highlighted.
- Notes: create (typed live in Mousepad and saved), append, list, read.
- Screen: `describe()` returns a deterministic text summary (active window, open windows, current URL, open note text, today's events) plus a screenshot for cards.
- `stop()` cancels the current action. `reset()` (dev only) wipes the volume back to the seed state.

**Memory store (SQLite + FTS5, on the user's volume or a per-user DB)**
- **Activity log:** every tool call and bridge action, with timestamp, session id, app, a human description and the key data (query, URL plus title, event, note title).
- **Facts:** things the user explicitly asks Atlas to remember ("remember that I prefer spicy food").
- **Session summaries** written at logout.
- Full-text search across the activity log, facts, notes content, calendar events and browser history titles, so `recall("that ramen place")` finds the right items with dates.
- No LLM: summaries are templated from structured data. The VoiceOS agent does the natural-language reasoning on top.

**Events websocket**
- Emits `session_state`, `action_started`, `action_progress`, `action_done`, `memory_saved` and `error`, each with app, a one-line description and click coordinates when relevant.

### 3. VoiceOS tools (remote MCP server)
Snake_case names, routing-rule descriptions, every property described. If Atlas is logged out, every tool returns a clear message: "Atlas is logged out. Open the Atlas page and log in."
- `search_web(query)`: "search / look up / find…". Card: top 3 results.
- `read_page(url_or_result_number)`: "open the first one / tell me more about that".
- `open_website(url)`
- `get_calendar(range)`: "what's on my calendar today / this week". Card: an agenda.
- `add_event(title, start, end, location?, notes?)`: **confirmation card**, then an event card.
- `move_event(event, new_start)` (with confirmation) and `cancel_event(event)` (with confirmation).
- `write_note(title, body)`, `append_note(title, text)`, `list_notes()`, `read_note(title)`. Card: a note preview.
- `look_at_screen()`: "what are you doing / what's on your screen".
- `recall(query)`: "what was that restaurant / what did I look up about X / when did I…". Returns matching memories with dates.
- `last_session()`: "what did we do last time / catch me up". Returns the last session's summary.
- `remember(fact)`: "remember that…". Card: "Saved to Atlas's memory".
- `whats_new()`: a welcome-back briefing (upcoming events, recent notes, open threads).
- `stop()`
- Fast intents: stop, what's on my calendar, what's on your screen, catch me up.
- Setup fields: `ATLAS_URL`, `ATLAS_TOKEN`. List only our domain in `domains`. Brand it as "Atlas" per the branding docs.
- Throw actionable errors; never fabricate data.
- A CLI script that calls every tool directly, for testing without speaking.

### 4. /web — the page
This is the product judges see. It must feel like logging into another machine.
- **Login screen:** a macOS-fast-user-switching-style screen with the Atlas avatar, "Atlas · second user", and a big "Log in" button. If Atlas has memory, it shows "Last seen 2 hours ago · 3 notes · 2 events".
- **Boot transition:** a smooth animation (a cube-flip or fade like fast user switching) plus "Waking Atlas…" while the container starts.
- **Welcome toast** on login with the `welcome` summary ("Welcome back. Last time: lunch at Kinton booked for Thursday.").
- **Active session:** the noVNC desktop fills the page (view-only, scaled to fit), with a thin, elegant top bar: Atlas avatar, "Controlled by VoiceOS", a session timer, a live status pill (idle / working) that pulses while an action runs, a "Memory" button, and "Log out".
  - Overlays on the desktop: a soft glow while an action runs, a ripple at click coordinates, and a "typing…" label.
  - A slide-out **activity drawer:** a live log of actions with app icons and timestamps, with memory saves highlighted.
  - A **Memory panel:** a timeline of past sessions and remembered facts, searchable.
- **Logout:** a "Saving Atlas's session…" animation, then a **session recap card** (duration, searches, notes, events, pages, and the facts learned), then back to the login screen.
- Dark theme, one strong accent, great typography (Inter or Geist), Framer Motion transitions, designed for a 1080p projector. Auto-reconnecting websocket with clear offline and error states.
- **No controls for the AI on the page** (voice only). A hidden debug panel (`Ctrl+Shift+D`) calls tools directly, for testing and an emergency fallback.

## Milestones (verify each)

1. **Desktop + persistence (60 min).** Login starts the container and the page shows the desktop. Write a file, log out, log back in, and the file is still there. *Check:* an automated test of this.
2. **Bridge actions (45 min).** Search, read a page, create a note, add, list and move calendar events, all visible on screen. *Check:* a script runs each and asserts the results.
3. **VoiceOS integration (45 min).** It loads in VoiceOS, and "what's on my calendar this week" gets a real answer. Test and record whether one sentence chains multiple tools.
4. **Memory (45 min).** Activity log, `remember`, `recall`, `last_session`, the logout summary, the welcome-back summary.
5. **Web UI polish (in parallel from milestone 1, against mock events).**
6. **Demo hardening (rest).** Rehearse this script until it's reliable, and put it in the README:
   1. Open the page → "Log in" → boot animation → fresh desktop.
   2. "Search for good ramen near Toronto Metropolitan University." (visible search, results card)
   3. "Add lunch at the first one Friday at 1." (confirmation card → calendar updates live)
   4. "Actually, make it Thursday." (event moves)
   5. "Make a note with the address and what to order." (typed live)
   6. "Remember that I like my ramen spicy."
   7. "Log out" → session recap card.
   8. "Log in" again → welcome back: "Last time you booked lunch at … for Thursday."
   9. "What was that ramen place again?" → `recall` answers from memory.
   - Keep a pre-seeded volume with a couple of past sessions, so the Memory panel looks lived-in. Log the timing of every action.

## Deployment
- One Linux VM (Hetzner or Fly.io) runs everything via docker compose, behind HTTPS (Caddy or a cloudflared tunnel), so the MCP server and the page are reachable from the presenter's Mac. Document running on a laptop with local Docker as the fallback.
- `.env.example`: `ATLAS_TOKEN`, `VNC_PASSWORD`, `PUBLIC_URL`. **No LLM keys.**

## Quality bar
- It must work live. Fewer, rock-solid features beat many fragile ones.
- Every action is visible on Atlas's desktop.
- Logging out and back in must *never* lose data.
- No secrets in the repo. The README has the pitch, an architecture diagram (Mermaid), setup, the demo script and troubleshooting.

Start by reading the VoiceOS docs, then give me a 10-line plan (including what you learned about runtimes, background tools and confirmations), then build milestone 1.
