# STATUS - Person 2 (demo sites, scraping, change detection)
- done: demo sites (:8200, /admin, change_price.py), fetch_page (Nimble -> httpx -> Playwright, robots.txt), extract_items (data-* -> text heuristic -> Gemini via app.llm), snapshots, detect_changes, check_competitor + watcher + events, 26 tests passing
- next: rehearsals / bug fixes after merges
- blocked: nothing. NOTE for Person 1: gemini-2.5-flash is reported deprecated on 2026-12-01 (routes to gemini-3.5-flash-lite); consider setting GEMINI_MODEL=gemini-3.5-flash-lite in .env.example after testing with a real key.
