#!/usr/bin/env python3
"""Change demo-site data from the command line. Person 2 owns this.

  python scripts/change_price.py main            # Daily Grind latte -> 3.95 + oat fee
  python scripts/change_price.py shrink          # Bean There muffin 4oz -> 3oz
  python scripts/change_price.py reset
  python scripts/change_price.py set daily-grind Latte --price 4.10 [--size 12]
"""
import argparse, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import store

ap = argparse.ArgumentParser()
ap.add_argument("cmd", help="main | shrink | reset | set")
ap.add_argument("slug", nargs="?")
ap.add_argument("product", nargs="?")
ap.add_argument("--price", type=float)
ap.add_argument("--size", type=float)
a = ap.parse_args()
if a.cmd == "set":
    if not (a.slug and a.product):
        ap.error("set needs: slug product [--price X] [--size Y]")
    print(store.set_item(a.slug, a.product, a.price, a.size))
else:
    print(store.run_scenario(a.cmd))
