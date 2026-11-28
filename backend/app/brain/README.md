# brain/ (owner: Person 3)

Insights, actions + approval, ask-the-analyst, voice UI commands, threat score, briefing.

**Two tiers everywhere.** Gemini (via `app.llm`) phrases things; a template tier gives the same facts with no key,
no network, no wait. Every Gemini answer is validated before it is shown: every number must appear in the facts we
gave it, source ids must exist, sentence limits hold. If any check fails, the template text is used. The brain
never shows a number or a cause that isn't in the tracked data.

| function | what it does |
|---|---|
| `on_change` | plain-English insight + at most ONE connection sentence (e.g. "Daily Grind cut its latte 3 days after Corner Bean opened 200m away.") + 3 actions (match / promo / hold). Emits `insight`, `action_suggested`, `threat_updated`. |
| `select_action` | spoken option ("run the weekend promo", "match it", "hold") -> best open action across recent insights -> draft (new price, promo post, email) -> `awaiting_approval`. Nothing changes yet. |
| `approve` / `deny` | approve applies the draft to our menu (`approved`, `prices_updated`, threats recomputed). deny sets `dismissed`. |
| `ask` | answers from tracked data only, anchored to the hovered element (and the previous hover for "compare these"). Max 2 sentences, with sources. "I don't have data on that." / "I don't give investment advice." |
| `parse_ui_command` | regex for the demo lines, Gemini (validated against a fixed schema) for the rest. Actions: filter, zoom, compare, open, back, fullscreen, highlight. |
| `recompute_threats` | 0-100 per competitor, formula below. |
| `briefing` | 3-5 spoken-style sentences about the last 24 h incl. threat changes. Emits `speak`. |

## Threat score (for the main README)
| part | points |
|---|---|
| Price gap: average over shared products of (our price - their price) / our price, clamped to 0-20%, x 200 | 0-40 |
| Price drops in the last 14 days: +10 each | max 20 |
| Distance: under 300 m = 20, under 1 km = 10, otherwise 0 | 0-20 |
| New opening / expansion signal in the last 14 days | +10 |
| Review trend (review signals in the last 14 days, +5 rising / -5 falling) | -10..+10 |

The total is clamped to 0-100. The reason names the top 2 contributors, e.g. "Threat ↑: prices 21% below you, cut latte this week".
Distance only appears in the reason when there is nothing newer to say.

## Notes for the team
- Actions that don't change a price (fee_added, shrinkflation, ...) still get 3 actions. Approving them records the decision
  and shows the draft promo/email, but leaves our menu prices alone.
- `deny` emits no event (none in the contract), so the dashboard should clear the amber card itself.
