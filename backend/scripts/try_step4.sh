#!/bin/bash
# Person 2: starts demo site + backend with a throwaway DB, presses the main scenario,
# and prints the events that come out. Then shuts everything down.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DB=$(mktemp -d)/test.db
pkill -f "uvicorn app:app --port 8200" 2>/dev/null; pkill -f "uvicorn app.main:app --port 8001" 2>/dev/null
cd "$ROOT/demo-sites" && .venv/bin/python scripts/change_price.py reset >/dev/null
.venv/bin/uvicorn app:app --port 8200 >/dev/null 2>&1 & D=$!
cd "$ROOT/backend"
SIGNALGRID_DB=$DB WATCH_INTERVAL_SECONDS=2 .venv/bin/uvicorn app.main:app --port 8001 >/tmp/sg_backend.log 2>&1 & B=$!
sleep 6
echo "== quiet scans first (should be no changes) =="; sleep 3
curl -s localhost:8001/api/events/recent | .venv/bin/python -c "
import sys,json; ev=json.load(sys.stdin); ev=ev if isinstance(ev,list) else ev.get('events',[])
print(sorted({e['type'] for e in ev}), '| change_detected:', sum(e['type']=='change_detected' for e in ev))"
echo "== pressing: Daily Grind cuts latte + adds fee =="
curl -s -XPOST localhost:8200/admin/scenario/main >/dev/null; T0=$(date +%s); sleep 6
echo "== pressing: Bean There shrinks muffin =="
curl -s -XPOST localhost:8200/admin/scenario/shrink >/dev/null; sleep 5
curl -s localhost:8001/api/events/recent | .venv/bin/python -c "
import sys,json; ev=json.load(sys.stdin); ev=ev if isinstance(ev,list) else ev.get('events',[])
for e in ev:
    if e['type'] in ('change_detected','error','insight','action_suggested','ui_action'):
        p=e['payload']; print(e['type'].ljust(17), (p.get('severity','') if isinstance(p,dict) else '').ljust(7), (p.get('kind') or p.get('where') or '') if isinstance(p,dict) else '', '-', (p.get('summary') or p.get('message') or p.get('toast') or p.get('text') or '') if isinstance(p,dict) else len(p))
"
kill $B $D 2>/dev/null; cd "$ROOT/demo-sites" && .venv/bin/python scripts/change_price.py reset >/dev/null
