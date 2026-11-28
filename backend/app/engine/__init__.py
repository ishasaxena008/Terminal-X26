"""Engine package. Person 2 owns this."""
from .fetch import fetch_page
from .extract import extract_items, normalize_product
from .snapshots import normalize_text, content_hash, is_duplicate
from .detect import detect_changes
