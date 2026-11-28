# demo-sites/ (owner: Person 2)
Fake café sites on :8200 (`app.py` exposes a FastAPI `app`, which `make dev` picks up).
- Pages: /bean-there, /daily-grind. Control panel: /admin. Reset: `POST /api/reset`.
- Starting menus come from `shared/fixtures/demo_menus.json` (the backend seeds the same numbers).
- CLI: `python scripts/change_price.py main|shrink|reset|set <slug> <product> --price X`
