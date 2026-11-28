"""Run backend (:8000), web (:5173) and demo-sites (:8200) together. Cross-platform.

    python scripts/dev.py            # all three
    python scripts/dev.py backend    # just some of them
Owner: Person 1.
"""
import os
import shutil

import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY = sys.executable
NPM = shutil.which("npm") or "npm"

SERVICES = {
    "backend": ([PY, "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"], ROOT / "backend"),
    "web": ([NPM, "run", "dev"], ROOT / "web"),
    "demo": ([PY, "-m", "uvicorn", "app:app", "--app-dir", str(ROOT / "demo-sites"), "--host", "0.0.0.0", "--port", "8200", "--reload"], ROOT),
}


def main():
    wanted = sys.argv[1:] or list(SERVICES)
    procs = []
    for name in wanted:
        cmd, cwd = SERVICES[name]
        if name == "demo" and not (ROOT / "demo-sites" / "app.py").exists():
            print("[dev] demo-sites/app.py not there yet (Person 2) - skipping demo-sites")
            continue
        if name == "web" and not (ROOT / "web" / "node_modules").exists():
            print("[dev] web/node_modules missing - run `cd web && npm install` first; skipping web")
            continue
        print(f"[dev] starting {name}: {' '.join(cmd)}")
        procs.append((name, subprocess.Popen(cmd, cwd=cwd, shell=(os.name == "nt" and name == "web"))))
    print("[dev] backend http://localhost:8000/api/health  web http://localhost:5173  demo http://localhost:8200/admin")
    try:
        while True:
            for name, p in procs:
                if p.poll() is not None:
                    print(f"[dev] {name} exited with {p.returncode}")
                    raise KeyboardInterrupt
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass
    finally:
        for _, p in procs:
            if p.poll() is None:
                p.terminate()
        for _, p in procs:
            try:
                p.wait(timeout=5)
            except Exception:
                p.kill()


if __name__ == "__main__":
    main()
