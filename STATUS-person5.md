# Person 5 status (Frontend A)
- **Done:** rebased on Person 1's skeleton and replaced the placeholder web shell (Tailwind v4, so postcss/tailwind.config removed). Adapted to CONTRACT.md: `threat:<slug>` / `marker:signal:<id>` hover ids, `state_reset` refetch, `toast`/`hello` events, `zoom {competitor, days}`. Tested against the real backend: live WS, hover → /api/context, real select → approve updates the "us" column, ask bubble anchored with sources, voice UI + back, reset, VoiceOS toasts. No HTTP or console errors.
- **Next:** rerun the full scan → alert flow once Person 2's `detect_changes` and watcher land (main still has stubs, so a demo-site price change doesn't create a Change yet).
- **Blocked:** nothing.
