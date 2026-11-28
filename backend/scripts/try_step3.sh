#!/bin/bash
# Person 2: starts the demo site, runs the change-detection demo, stops the site.
cd "$(dirname "$0")/../../demo-sites" || exit 1
pkill -f "uvicorn app:app --port 8200" 2>/dev/null
.venv/bin/uvicorn app:app --port 8200 >/dev/null 2>&1 &
SERVER=$!
sleep 3
cd ../backend
.venv/bin/python - <<'PY'
import asyncio, subprocess
from app.engine import fetch_page, extract_items, detect_changes
OUR=[{"product":"Latte","price":4.75},{"product":"Blueberry Muffin","price":3.25}]
def snap(url):
    r=asyncio.run(fetch_page(url)); e=extract_items(r["text"],r["html"]); e["competitor_id"]=1; return e
def sc(n): subprocess.run(["../demo-sites/.venv/bin/python","../demo-sites/scripts/change_price.py",n],capture_output=True)
sc("reset")
for site,scn,nm in [("daily-grind","main","Daily Grind"),("bean-there","shrink","Bean There Café")]:
    a=snap(f"http://localhost:8200/{site}"); sc(scn); b=snap(f"http://localhost:8200/{site}")
    for c in detect_changes(a,b,OUR,nm): print(c.severity.upper(), c.kind, "-", c.summary)
sc("reset")
PY
kill $SERVER 2>/dev/null
