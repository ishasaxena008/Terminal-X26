"""Two fake café websites + an /admin panel. Person 2 owns this. Port 8200."""
from __future__ import annotations
from html import escape
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel
from typing import Optional
import store

app = FastAPI(title="SignalGrid demo sites")


@app.middleware("http")
async def no_cache(request, call_next):
    r = await call_next(request)
    r.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    r.headers["Pragma"] = "no-cache"
    return r


CSS = """
body{font-family:Georgia,serif;margin:0;color:#2b2118;background:#faf6f0}
.hero{background:#6b4226;color:#fff;padding:48px 32px}.hero h1{margin:0;font-size:42px}
main{max-width:760px;margin:0 auto;padding:24px 32px}
h2{border-bottom:2px solid #6b4226;padding-bottom:4px}
.item{display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px dotted #bbb}
.price{font-weight:bold}.size{color:#777;font-size:14px;margin-left:8px}
footer{background:#2b2118;color:#ddd;text-align:center;padding:20px;margin-top:40px;font-family:sans-serif}
"""


def fmt_size(it):
    s = it["size_oz"]
    if s is None:
        return ""
    return f"{s:g} oz"


@app.get("/", response_class=HTMLResponse)
def index():
    links = "".join(f'<li><a href="/{s}">{escape(store.load(s)["name"])}</a></li>' for s in store.SLUGS)
    return f"<h1>SignalGrid demo sites</h1><ul>{links}</ul><p><a href='/admin'>Admin</a></p><p>DEMO SITE: not a real business</p>"


def render_site(slug: str) -> str:
    site = store.load(slug)
    items = "".join(
        f'<div class="item" data-product="{escape(it["product"])}" data-price="{it["price"]:.2f}"'
        + (f' data-size-oz="{it["size_oz"]:g}"' if it["size_oz"] is not None else "")
        + f'><span class="name">{escape(it["product"])}<span class="size">{fmt_size(it)}</span></span>'
        f'<span class="price">${it["price"]:.2f}</span></div>'
        for it in site["items"]
    )
    fees = "".join(f'<li data-fee="{escape(f)}">{escape(f)}</li>' for f in site["fees"]) or "<li>No extra fees.</li>"
    pols = "".join(f'<li data-policy="{escape(p)}">{escape(p)}</li>' for p in site["policies"])
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>{escape(site['name'])}</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>{CSS}</style></head><body>
<section class="hero"><h1>{escape(site['name'])}</h1><p>{escape(site['tagline'])}</p><p>{escape(site['address'])}</p></section>
<main><h2>Menu</h2><div id="menu">{items}</div>
<h2>Fees &amp; policies</h2><ul id="fees">{fees}</ul><ul id="policies">{pols}</ul></main>
<footer>DEMO SITE: not a real business</footer></body></html>"""


# ---------- admin ----------
ADMIN_JS = """
async function post(url, body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
 const j=await r.json(); document.getElementById('msg').textContent=j.message||JSON.stringify(j); setTimeout(()=>location.reload(),600);}
function scenario(n){post('/admin/scenario/'+n)}
function save(slug,i){const p=document.getElementById(slug+'-p-'+i).value, s=document.getElementById(slug+'-s-'+i).value;
 post('/admin/item',{slug,product:document.getElementById(slug+'-n-'+i).dataset.name,price:parseFloat(p),size_oz:s===''?null:parseFloat(s)})}
function addFee(slug){const v=document.getElementById(slug+'-fee').value.trim(); if(v) post('/admin/fee',{slug,fee:v,add:true})}
function rmFee(slug,f){post('/admin/fee',{slug,fee:f,add:false})}
"""


@app.get("/admin/", response_class=HTMLResponse)
@app.get("/admin", response_class=HTMLResponse)
def admin():
    btns = "".join(
        f'<button onclick="scenario(\'{k}\')">{escape(v)}</button>' for k, v in store.SCENARIOS.items()
    )
    blocks = ""
    for slug in store.SLUGS:
        site = store.load(slug)
        rows = ""
        for i, it in enumerate(site["items"]):
            sz = "" if it["size_oz"] is None else f'{it["size_oz"]:g}'
            rows += (f'<tr><td id="{slug}-n-{i}" data-name="{escape(it["product"])}">{escape(it["product"])}</td>'
                     f'<td>$<input id="{slug}-p-{i}" value="{it["price"]:.2f}" size="5"></td>'
                     f'<td><input id="{slug}-s-{i}" value="{sz}" size="3"> oz</td>'
                     f'<td><button onclick="save(\'{slug}\',{i})">Save</button></td></tr>')
        fees = "".join(
            f'<li>{escape(f)} <button onclick="rmFee(\'{slug}\',this.dataset.f)" data-f="{escape(f)}">remove</button></li>'
            for f in site["fees"]) or "<li><i>no fees</i></li>"
        blocks += (f'<section><h2>{escape(site["name"])} <a href="/{slug}" target="_blank">view site</a></h2>'
                   f'<table>{rows}</table><h3>Fees</h3><ul>{fees}</ul>'
                   f'<input id="{slug}-fee" placeholder="e.g. Oat milk surcharge: $0.50" size="34">'
                   f'<button onclick="addFee(\'{slug}\')">Add fee</button></section>')
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Demo admin</title><style>
body{{font-family:-apple-system,sans-serif;max-width:900px;margin:24px auto;padding:0 16px}}
button{{padding:6px 12px;margin:2px;cursor:pointer}}.sc button{{display:block;font-size:16px;padding:12px;width:100%;margin:8px 0}}
section{{border:1px solid #ccc;border-radius:8px;padding:12px 16px;margin:16px 0}}td{{padding:3px 10px}}
#msg{{color:#0a7;font-weight:bold;min-height:1.5em}}</style></head><body>
<h1>Demo-site control panel</h1><p>DEMO ONLY: changes the fake café sites.</p>
<div class="sc">{btns}</div><div id="msg"></div>{blocks}<script>{ADMIN_JS}</script></body></html>"""


class ItemIn(BaseModel):
    slug: str
    product: str
    price: Optional[float] = None
    size_oz: Optional[float] = None


class FeeIn(BaseModel):
    slug: str
    fee: str
    add: bool = True


@app.post("/admin/scenario/{name}")
def scenario(name: str):
    try:
        return {"ok": True, "message": "Done: " + store.run_scenario(name)}
    except ValueError as e:
        raise HTTPException(404, str(e))


@app.post("/admin/item")
def item(b: ItemIn):
    try:
        return {"ok": True, "message": store.set_item(b.slug, b.product, b.price, b.size_oz)}
    except (ValueError, FileNotFoundError) as e:
        raise HTTPException(400, str(e))


@app.post("/admin/fee")
def fee(b: FeeIn):
    (store.add_fee if b.add else store.remove_fee)(b.slug, b.fee)
    return {"ok": True, "message": f"Fee {'added' if b.add else 'removed'}"}


@app.post("/api/reset")
def api_reset():
    """Called by the backend's /api/reset so `make reset` resets everything."""
    store.reset()
    return {"ok": True}


@app.get("/{slug}", response_class=HTMLResponse)
def site_page(slug: str):
    if slug not in store.SLUGS:
        raise HTTPException(404, "No such demo site")
    return render_site(slug)
