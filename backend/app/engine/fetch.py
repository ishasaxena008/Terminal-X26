"""Fetch a page. Person 2 owns this.

Local/demo URLs -> httpx directly. Real URLs -> Nimble (step 6, not yet) -> httpx -> Playwright.
Returns {text, html, source, ms}.
"""
from __future__ import annotations
import time
from urllib.parse import urlparse
import httpx
from bs4 import BeautifulSoup

LOCAL_HOSTS = {"localhost", "127.0.0.1", "0.0.0.0", "::1"}
UA = "SignalGridBot/0.1 (hackathon demo; public pages only)"


def is_local(url: str) -> bool:
    host = urlparse(url).hostname or ""
    return host in LOCAL_HOSTS or host.startswith("192.168.") or host.startswith("10.")


def html_to_text(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for t in soup(["script", "style", "noscript"]):
        t.decompose()
    lines = [" ".join(l.split()) for l in soup.get_text("\n").splitlines()]
    return "\n".join(l for l in lines if l)


async def _httpx_fetch(url: str) -> str:
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers={"User-Agent": UA}) as c:
        r = await c.get(url)
        r.raise_for_status()
        return r.text


async def _playwright_fetch(url: str) -> str:
    from playwright.async_api import async_playwright  # optional dependency
    async with async_playwright() as p:
        b = await p.chromium.launch()
        try:
            page = await b.new_page()
            await page.goto(url, timeout=15000)
            return await page.content()
        finally:
            await b.close()


async def fetch_page(url: str) -> dict:
    t0 = time.perf_counter()
    source, html, err = "httpx", None, None
    # (step 6 will add: if not is_local(url) and Nimble enabled -> try Nimble first)
    try:
        html = await _httpx_fetch(url)
    except Exception as e:  # fall through to playwright
        err = e
        try:
            html = await _playwright_fetch(url)
            source = "playwright"
        except Exception:
            raise RuntimeError(f"fetch failed for {url}: {err}") from err
    return {"text": html_to_text(html), "html": html, "source": source,
            "ms": int((time.perf_counter() - t0) * 1000)}
