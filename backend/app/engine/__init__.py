"""Engine package. PERSON 2 OWNS THIS.

fetch.py (fetch_page) | extract.py (extract_items) | snapshots.py | detect.py (detect_changes)
checker.py (check_competitor + watcher)
"""
from .fetch import fetch_page
from .extract import extract_items, normalize_product
from .snapshots import normalize_text, content_hash, is_duplicate
from .detect import detect_changes
from .checker import check_competitor, start_watcher, stop_watcher
