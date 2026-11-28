# lets `pytest backend/tests/...` work from the repo root (Person 1)
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
