# demo-sites/ (owner: Person 2)
Convention so `make dev` picks it up: `demo-sites/app.py` exposes a FastAPI `app`; it runs on :8200.
Starting menus must match `shared/fixtures/demo_menus.json` (the backend seeds the same numbers as the baseline snapshot).
Please expose `POST /api/reset` (resets both sites to base data) - the backend's `/api/reset` calls it best-effort so `make reset` resets everything.
