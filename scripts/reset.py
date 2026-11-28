"""Reset the demo: POST /api/reset on the running backend; if it's down, reset the DB directly.
Owner: Person 1."""
import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
url = os.getenv("BACKEND_URL", "http://localhost:8000") + "/api/reset"
token = os.getenv("API_TOKEN", "devtoken")

try:
    req = urllib.request.Request(url, data=b"{}", method="POST",
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        print("reset via backend:", json.loads(r.read()))
except Exception as e:
    print(f"backend not reachable ({e}); resetting DB directly")
    sys.exit(subprocess.call([sys.executable, "-m", "app.seed", "--reset"], cwd=ROOT / "backend"))
