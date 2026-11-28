"""Env + paths. Owner: Person 1."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]          # repo root
BACKEND = ROOT / "backend"
FIXTURES = ROOT / "shared" / "fixtures"
load_dotenv(ROOT / ".env")


def env(key: str, default: str = "") -> str:
    v = os.getenv(key)
    if v is None:
        return default
    v = v.split(" #")[0].strip()   # tolerate inline comments copied from .env.example
    return v or default


def env_bool(key: str, default: bool) -> bool:
    return env(key, str(default)).lower() in ("1", "true", "yes", "on")


API_TOKEN = env("API_TOKEN", "devtoken")
DEMO_SITE_URL = env("DEMO_SITE_URL", "http://127.0.0.1:8200").rstrip("/")
PUBLIC_BACKEND_URL = env("PUBLIC_BACKEND_URL", "")
WATCH_INTERVAL_SECONDS = float(env("WATCH_INTERVAL_SECONDS", "10"))
WATCHER_ENABLED = env_bool("WATCHER_ENABLED", True)
# real (non-local) competitor sites are rechecked at most this often; the local demo sites every WATCH_INTERVAL
REAL_SITE_INTERVAL_SECONDS = float(env("REAL_SITE_INTERVAL_SECONDS", "1800"))
# true = fill an empty DB with the hackathon demo cafés (shared/fixtures); false = start empty, the owner types data in
SEED_DEMO = env_bool("SEED_DEMO", False)
OUR_LAT = float(env("OUR_LAT", "43.6577"))
OUR_LNG = float(env("OUR_LNG", "-79.3788"))
DB_PATH = Path(env("SIGNALGRID_DB", str(BACKEND / "data" / "signalgrid.db")))

# the business SignalGrid works for (shown in the grid, prompts and drafted posts)
OUR_NAME = env("OUR_NAME") or "Your café"
