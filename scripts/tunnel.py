"""Public URL for the backend via a Cloudflare quick tunnel. Owner: Person 1.

    python scripts/tunnel.py            # tunnels http://127.0.0.1:8000
    python scripts/tunnel.py 8100       # tunnel another port (e.g. Person 4's remote-mcp)

- Prints the public URL in a big banner and saves it to .tunnel-url (git-ignored).
- If cloudflared dies, it restarts automatically. A restart gives a NEW URL: re-read the banner and
  give it to Person 4 (VoiceOS API_URL setup field).
- Ctrl+C stops it.
Needs cloudflared: winget install Cloudflare.cloudflared  |  brew install cloudflared
"""
import glob
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
URL_RE = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")


def find_cloudflared() -> str:
    exe = shutil.which("cloudflared")
    if exe:
        return exe
    candidates = glob.glob(os.path.expandvars(
        r"%LOCALAPPDATA%\Microsoft\WinGet\Packages\Cloudflare.cloudflared*\cloudflared.exe"))
    candidates += [r"C:\Program Files\cloudflared\cloudflared.exe", r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
                   "/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared"]
    for c in candidates:
        if os.path.exists(c):
            return c
    sys.exit("cloudflared not found. Install it: winget install Cloudflare.cloudflared  (Mac: brew install cloudflared)")


def banner(url: str) -> None:
    line = "=" * (len(url) + 8)
    print(f"\n{line}\n    {url}\n{line}")
    print(f"  Public backend URL (port {PORT}). Saved to .tunnel-url")
    print(f"  Health check:  {url}/api/health")
    print("  Give this to Person 4 for the VoiceOS API_URL setup field.\n", flush=True)


def check_health(url: str) -> None:
    """The new hostname can take up to a minute to resolve. Keep trying quietly."""
    for _ in range(30):
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=5) as r:
                if b'"ok"' in r.read():
                    print(f"  [ok] backend reachable through the tunnel: {url}/api/health", flush=True)
                    return
        except Exception:
            pass
        time.sleep(3)
    print("  [warn] couldn't reach the backend through the tunnel from this machine yet.\n"
          f"         Is the backend running on port {PORT}? (Your own DNS may also just be slow; try from a phone.)",
          flush=True)


def run_once(exe: str) -> int:
    cmd = [exe, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PORT}"]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding="utf-8", errors="replace")
    found = False
    try:
        for line in proc.stdout:
            if not found:
                m = URL_RE.search(line)
                if m:
                    found = True
                    url = m.group(0)
                    (ROOT / ".tunnel-url").write_text(url + "\n", encoding="utf-8")
                    banner(url)
                    threading.Thread(target=check_health, args=(url,), daemon=True).start()
            if " ERR " in line or "failed" in line.lower():
                print("  [cloudflared] " + line.strip(), flush=True)
        return proc.wait()
    except KeyboardInterrupt:
        proc.terminate()
        raise


def main() -> None:
    exe = find_cloudflared()
    print(f"Starting Cloudflare quick tunnel -> http://127.0.0.1:{PORT}  (Ctrl+C to stop)", flush=True)
    while True:
        try:
            code = run_once(exe)
        except KeyboardInterrupt:
            print("\nTunnel stopped.")
            return
        print(f"\n  [!] cloudflared exited ({code}). Restarting in 3s. The URL WILL CHANGE.", flush=True)
        time.sleep(3)


if __name__ == "__main__":
    main()
