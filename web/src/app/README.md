# App shell (Person 5): slots for Person 6

`app/slots.tsx` picks up your components automatically. There's nothing to wire up and no files of mine to edit.

| Your file | Export | Props | Rendered in |
|---|---|---|---|
| `src/features/listen/index.ts(x)` | `ListeningPill` | none | Top bar, right side |
| `src/features/listen/index.ts(x)` | `ResearchCard` | `{ card: ResearchCard }` | Alert feed, sorted by `created_at` |
| `src/features/timeline/index.ts(x)` | `Timeline` | `{ className?: string }` | Middle column under the grid. It fills the column when `view.fullscreen === 'timeline'`. |

Until those files exist, the stand-ins in `app/fallbacks.tsx` render.
The alert feed already shows a "🎧 You mentioned… researching" card on `mention_detected`, and replaces it with your `ResearchCard` when `research_ready` arrives.

Hover: wrap each chart point or marker with `useHoverContext` (or `postHover` + `data-hover-id`). Use `kind: 'chart_point' | 'news_marker'`.
