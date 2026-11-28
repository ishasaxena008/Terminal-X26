# SignalGrid UI kit (Person 5)

Dark "war room" look. The tokens are Tailwind classes, defined in `src/styles/index.css`:

| Token | Hex | Class examples |
|---|---|---|
| background | `#0B0F14` | `bg-bg` |
| panel | `#111827` | `bg-panel` (and `bg-panel-2` for cards inside panels) |
| border | `#1F2937` | `border-line` (`border-line-2` is a bit lighter) |
| text | | `text-ink`, `text-ink-2`, `text-ink-3` (muted) |
| accent cyan | `#22D3EE` | `text-accent`, `bg-accent/10` |
| danger | `#F43F5E` | `text-danger` |
| amber | `#F59E0B` | `text-amber` |
| green | `#10B981` | `text-green` |

Use the `tnum` class (tabular numbers) on every price.

```tsx
import { Panel, Badge, Stat, Button, Skeleton, Sparkline, Toaster, toast, cx } from '@/lib/ui'

<Panel title="Price timeline" actions={<Badge tone="accent">30d</Badge>} bodyClassName="p-3">…</Panel>
<Badge tone="danger">HIGH</Badge>            // tones: neutral | accent | danger | amber | green
<Stat label="Threat" value={74} delta={26} />
<Button variant="chip" size="sm">Match it</Button>   // primary | ghost | danger | success | chip
<Skeleton className="h-10 w-full" />
<Sparkline values={[40, 42, 48, 74]} color="#F43F5E" />
toast('Showing Daily Grind · last 30 days', 'ui')    // voice | ui | error | info | success
```

## Data layer

| Import | What it is |
|---|---|
| `@/lib/types` | Types that mirror §C.6 and §C.7.2 exactly |
| `@/lib/api` → `api.*` | Typed client for every endpoint, e.g. `api.history({competitor, product, days})`, `api.listen(true)`, `api.mentions(text, 'listen')`. Mock mode answers locally. |
| `@/lib/ws` → `onEvent(fn)` | Subscribe to every live event (`{type, payload}`). Returns an unsubscribe function. |
| `@/state/store` → `useStore` | Zustand store: `grid`, `threats`, `insights`, `signals`, `research`, `listening`, `hover`, `prevHover`, **`view`**, … |
| `@/lib/hover` → `useHoverContext(ctx)` | Spread the returned props on any element: `<g {...useHoverContext({...})}>`. For loops or charts, use `postHover(ctx)` inside `onMouseEnter`, and set `data-hover-id={ctx.element_id}` so point-and-ask can draw rings and anchor bubbles. |

`view` is `{ competitor: slug|null, product, days, fullscreen: 'timeline'|'grid'|null, compare: slug[]|null, open }`.
Voice `ui_action` events change it, so the timeline only needs to read it.

## Mock mode

When `/api/health` doesn't answer, the app runs on fixtures. It uses `../shared/fixtures/*` when that folder exists, and `src/lib/mock/data.ts` otherwise. It switches to live data automatically once the backend comes up.
To force mock mode, add `?mock=1` to the URL or set `VITE_MOCK=1`. In mock mode, **Ctrl+Shift+D → Force scan → Daily Grind** plays the main scenario.
