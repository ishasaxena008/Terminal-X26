"""Fetch a page. Person 2 owns this.

Local/demo URLs -> httpx directly. Real URLs -> Nimble (step 6, not yet) -> httpx -> Playwright.
Returns {text, html, source, ms}.
"""
from __future__ import annotations
import os
import time
from urllib import robotparser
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


NIMBLE_URL = "https://sdk.nimbleway.com/v2/extract"   # docs.nimbleway.com/nimble-sdk/web-tools/extract/quickstart


def _nimble_key() -> str:
    key = os.getenv("NIMBLE_API_KEY", "").split(" #")[0].strip()
    on = os.getenv("USE_NIMBLE", "true").split(" #")[0].strip().lower() in ("1", "true", "yes", "on")
    return key if on else ""


async def _nimble_post(payload: dict, key: str) -> dict:
    async with httpx.AsyncClient(timeout=15.0) as c:
        r = await c.post(NIMBLE_URL, json=payload,
                         headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        r.raise_for_status()
        return r.json()


async def _nimble_fetch(url: str, key: str) -> str:
    """Nimble Extract: POST {url, render:"auto", formats:["html"]} -> {status, data:{html}}."""
    j = await _nimble_post({"url": url, "render": "auto", "formats": ["html"]}, key)
    html = (j.get("data") or {}).get("html") or ""
    if j.get("status") != "success" or len(html_to_text(html)) < 40:   # docs: "success" can still be a block page
        raise RuntimeError(f"nimble returned no usable page (status={j.get('status')})")
    return html


async def _robots_allows(url: str) -> bool:
    """Public pages only, respect robots.txt. If robots.txt can't be read, allow."""
    u = urlparse(url)
    try:
        async with httpx.AsyncClient(timeout=4.0, headers={"User-Agent": UA}) as c:
            r = await c.get(f"{u.scheme}://{u.netloc}/robots.txt")
        if r.status_code != 200:
            return True
        rp = robotparser.RobotFileParser()
        rp.parse(r.text.splitlines())
        return rp.can_fetch(UA, url)
    except Exception:
        return True


def _pdf_to_html(data: bytes) -> str:
    """PDF menu -> one <p> per line, so the usual text pipeline reads it."""
    import io
    import html as _html
    from pypdf import PdfReader
    text = "\n".join((pg.extract_text() or "") for pg in PdfReader(io.BytesIO(data)).pages[:10])
    return "".join(f"<p>{_html.escape(l)}</p>" for l in text.splitlines() if l.strip())


class _Page(str):
    """html string that also remembers the final URL after redirects."""
    final_url: str = ""


async def _httpx_fetch(url: str) -> str:
    """html (PDFs turned into simple html); `.final_url` is where redirects ended."""
    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True, headers={"User-Agent": UA}) as c:
        r = await c.get(url)
        r.raise_for_status()
        pdf = "pdf" in r.headers.get("content-type", "") or r.content[:5] == b"%PDF-"
        page = _Page(_pdf_to_html(r.content) if pdf else r.text)
        page.final_url = str(r.url)
        return page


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


def is_pdf(url: str) -> bool:
    return urlparse(url).path.lower().endswith(".pdf")


async def fetch_page(url: str) -> dict:
    """{text, html, source, ms, url}; `url` is where the page ended up after redirects."""
    t0 = time.perf_counter()
    source, html, err, final = "httpx", None, None, url
    if not is_local(url):
        if not await _robots_allows(url):
            raise RuntimeError(f"robots.txt disallows fetching {url}")
        key = _nimble_key()
        if key and not is_pdf(url):   # real sites: Nimble first, then fall through to httpx
            try:
                html, source = await _nimble_fetch(url, key), "nimble"
            except Exception as e:
                err = e
    if html is None:
        try:
            html, source = await _httpx_fetch(url), "httpx"
            final = getattr(html, "final_url", "") or url
        except Exception as e:  # fall through to playwright
            err = e
            try:
                html, source = await _playwright_fetch(url), "playwright"
            except Exception:
                raise RuntimeError(f"fetch failed for {url}: {err}") from err
    if source == "nimble":        # Nimble doesn't report redirects; a cheap HEAD does
        try:
            async with httpx.AsyncClient(timeout=4.0, follow_redirects=True, headers={"User-Agent": UA}) as c:
                final = str((await c.head(url)).url)
        except Exception:
            pass
    return {"text": html_to_text(html), "html": html, "source": source, "url": final,
            "ms": int((time.perf_counter() - t0) * 1000)}
