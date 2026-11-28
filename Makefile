PY ?= python

.PHONY: install dev backend web demo seed reset test tunnel

install:
	$(PY) -m pip install -r backend/requirements.txt
	cd web && npm install

# backend :8000 + web :5173 + demo-sites :8200 together (Ctrl+C stops all)
dev:
	$(PY) scripts/dev.py

backend:
	cd backend && $(PY) -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

web:
	cd web && npm run dev

demo:
	$(PY) -m uvicorn app:app --app-dir demo-sites --host 0.0.0.0 --port 8200 --reload

seed:
	cd backend && $(PY) -m app.seed

# resets via the running backend if it's up, else directly in the DB
reset:
	$(PY) scripts/reset.py

test:
	cd backend && $(PY) -m pytest -q tests

# public URL for the backend (Cloudflare quick tunnel; URL changes on restart)
tunnel:
	$(PY) scripts/tunnel.py
