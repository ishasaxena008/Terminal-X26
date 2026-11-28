// Generates shared/fixtures/{state.json, ask.json, research_card.json, briefing.json, events.jsonl}
// from shared/fixtures/demo_menus.json. Run: node scripts/gen_fixtures.mjs   (Owner: Person 1)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const F = (p) => path.join(root, "shared", "fixtures", p);
const menus = JSON.parse(fs.readFileSync(F("demo_menus.json"), "utf8"));
const NOW = new Date("2026-11-28T17:00:00Z");
const ago = (days) => new Date(NOW.getTime() - days * 864e5).toISOString();
const r2 = (x) => Math.round(x * 100) / 100;

const PRODUCTS = menus.us.items.map((i) => i.product);
const ours = Object.fromEntries(menus.us.items.map((i) => [i.product, i]));

const competitors = menus.competitors.map((c, i) => ({
  id: i + 1, name: c.name, slug: c.slug, kind: c.kind,
  url: c.kind === "web" ? `http://localhost:8200${c.path}` : null,
  phone: c.phone ?? null, distance_m: c.distance_m,
  last_checked_at: c.kind === "web" ? ago(8 / 86400) : null, status: "ok",
}));

function grid(overrides = {}) {
  const cells = [];
  for (const product of PRODUCTS) {
    const row = [];
    const o = ours[product];
    row.push({ product, slug: "us", price: o.price, size_oz: o.size_oz, source: "us" });
    for (const c of menus.competitors) {
      const it = c.items.find((x) => x.product === product);
      if (!it) continue;
      const ov = overrides[`${c.slug}:${product}`];
      row.push({ product, slug: c.slug, price: ov?.price ?? it.price, size_oz: it.size_oz,
        source: c.kind === "phone" ? "phone" : c.kind === "seeded" ? "seed" : "web",
        ...(ov ? { changed_at: ov.changed_at, prev_price: it.price } : {}) });
    }
    const min = Math.min(...row.map((r) => r.price));
    for (const r of row) {
      cells.push({ ...r,
        price_per_oz: r.size_oz ? r2(r.price / r.size_oz) : null,
        delta_pct: r.slug === "us" ? 0 : r2(((r.price - o.price) / o.price) * 100),
        cheapest: r.price === min, changed_at: r.changed_at ?? null, prev_price: r.prev_price ?? null });
    }
  }
  return { products: PRODUCTS,
    columns: [{ slug: "us", name: menus.us.name, is_us: true }, ...menus.competitors.map((c) => ({ slug: c.slug, name: c.name, is_us: false }))],
    cells };
}

const signals = menus.signals.map((s, i) => {
  const c = competitors.find((x) => x.slug === s.competitor_slug);
  return { id: i + 1, competitor_slug: s.competitor_slug, competitor_name: c?.name ?? null, type: s.type,
    headline: s.headline, url: s.url, source: s.source, at: ago(s.days_ago), demo: s.demo };
});

const threats = [
  { slug: "daily-grind", name: "Daily Grind", score: 31, prev_score: 31, reason: "Threat: 250m away, new café opened nearby this week", sparkline: [28, 28, 29, 29, 31, 31, 31] },
  { slug: "joes-bakery", name: "Joe's Bakery", score: 28, prev_score: 28, reason: "Threat: prices 9% below you, 800m away", sparkline: [28, 28, 28, 28, 28, 28, 28] },
  { slug: "bean-there", name: "Bean There Café", score: 10, prev_score: 14, reason: "Threat ↓: raised latte 2 weeks ago, 600m away", sparkline: [14, 14, 14, 10, 10, 10, 10] },
  { slug: "starbucks", name: "Starbucks", score: 10, prev_score: 10, reason: "Threat: 400m away, priced above you", sparkline: [10, 10, 10, 10, 10, 10, 10] },
];

const researchCard = {
  id: 1, mention_id: 1, name: "Pilot Coffee", status: "ready",
  summary: "Pilot Coffee Roasters is a Toronto specialty roaster with several cafés. Search found a location about 650m from you.",
  distance_m: 650,
  prices: [{ product: "Latte", price: 5.25, source: "menu page" }],
  news: [{ headline: "Example headline - replaced by real Nimble search results", url: "https://example.com", source: "example" }],
  threat_estimate: 22, created_at: ago(0),
};

const state = {
  our_menu: menus.us.items.map((i, k) => ({ id: k + 1, ...i })),
  competitors, grid: grid(), threats, insights: [], signals, research: [], listening: false,
  last_scan_at: ago(8 / 86400),
};
fs.writeFileSync(F("state.json"), JSON.stringify(state, null, 2));

// ---- main scenario as a WS event sequence ----
const change1 = { id: 2, competitor_slug: "daily-grind", competitor_name: "Daily Grind", detected_at: ago(0), kind: "price_down",
  product: "Latte", before: 4.75, after: 3.95, pct: -16.84, severity: "high",
  summary: "Daily Grind cut its latte from $4.75 to $3.95 (−17%), now 17% below yours." };
const change2 = { id: 3, competitor_slug: "daily-grind", competitor_name: "Daily Grind", detected_at: ago(0), kind: "fee_added",
  product: null, before: null, after: null, pct: null, severity: "high", summary: "Daily Grind added a fee: Oat milk +$0.50." };
const actions = [
  { id: 1, insight_id: 1, kind: "match", label: "Match: latte $3.95", status: "suggested", draft: null },
  { id: 2, insight_id: 1, kind: "promo", label: "Weekend latte $3.75 Sat–Sun", status: "suggested", draft: null },
  { id: 3, insight_id: 1, kind: "hold", label: "Hold at $4.75: their new oat-milk fee narrows the gap", status: "suggested", draft: null },
];
const insight = { id: 1, change: change1,
  text: "Daily Grind's latte is now $0.80 cheaper than yours, 250m away.",
  connection: "Daily Grind cut its latte 3 days after Corner Bean opened 200m away.",
  sources: [{ type: "change", id: 2, label: "Latte price cut" }, { type: "signal", id: 1, label: "Corner Bean opening" }],
  actions };
const awaiting = { ...actions[1], status: "awaiting_approval",
  draft: { product: "Latte", new_price: 3.75, promo_post: "This weekend only: lattes $3.75 at Priya's Café ☕", email: "Hi neighbours - lattes are $3.75 this Saturday and Sunday. See you soon! - Priya" } };
const ask = { answer: "Daily Grind cut its latte from $4.75 to $3.95 today, 3 days after Corner Bean opened 200m away.",
  sources: [{ type: "change", id: 2, label: "Latte price cut" }, { type: "signal", id: 1, label: "Corner Bean opening" }],
  anchor: "cell:daily-grind:Latte" };
const ui = { action: "zoom", params: { competitor: "daily-grind", days: 30 }, toast: "Showing Daily Grind · last 30 days" };
const briefing = { text: "", sentences: [
  "Overnight, Daily Grind cut its latte to $3.95, 17% below yours, and added a 50-cent oat-milk fee.",
  "That came 3 days after Corner Bean opened 200 metres from them.",
  "Daily Grind's threat score rose from 31 to 45.",
  "Everyone else held their prices." ] };
briefing.text = briefing.sentences.join(" ");
const grid2 = grid({ "daily-grind:Latte": { price: 3.95, changed_at: ago(0) } });

const ev = [
  ["voice_command", { tool: "listen", text: "on", at: ago(0) }],
  ["listening", { on: true }],
  ["mention_detected", { entity: "Pilot Coffee", source: "listen" }],
  ["research_ready", researchCard],
  ["listening", { on: false }],
  ["scan_started", { slug: "daily-grind" }],
  ["change_detected", change1],
  ["change_detected", change2],
  ["scan_finished", { slug: "daily-grind", changes: 2, ms: 412 }],
  ["ui_action", { action: "highlight", params: { competitor: "daily-grind", product: "Latte" }, toast: "New: Daily Grind cut its latte" }],
  ["prices_updated", grid2],
  ["insight", insight],
  ["action_suggested", actions],
  ["threat_updated", { slug: "daily-grind", name: "Daily Grind", score: 45, prev_score: 31, reason: "Threat ↑: cut latte this week, 250m away", sparkline: [28, 29, 29, 31, 31, 31, 45] }],
  ["voice_command", { tool: "respond", text: "run the weekend promo", at: ago(0) }],
  ["awaiting_approval", awaiting],
  ["voice_command", { tool: "approve", text: "", at: ago(0) }],
  ["approved", { ...awaiting, status: "approved" }],
  ["prices_updated", grid2],
  ["voice_command", { tool: "ask", text: "why did this drop?", at: ago(0) }],
  ["answer", ask],
  ["voice_command", { tool: "show", text: "show me Daily Grind over the last month", at: ago(0) }],
  ["ui_action", ui],
  ["ui_action", { action: "back", params: {}, toast: "Back" }],
  ["signal", signals[0]],
  ["voice_command", { tool: "briefing", text: "what changed overnight?", at: ago(0) }],
  ["speak", { text: briefing.text }],
  ["error", { where: "engine.check_competitor:bean-there", message: "example error event" }],
];
fs.writeFileSync(F("events.jsonl"), ev.map(([type, payload]) => JSON.stringify({ type, payload })).join("\n") + "\n");
fs.writeFileSync(F("ask.json"), JSON.stringify(ask, null, 2));
fs.writeFileSync(F("research_card.json"), JSON.stringify(researchCard, null, 2));
fs.writeFileSync(F("briefing.json"), JSON.stringify(briefing, null, 2));
fs.writeFileSync(F("ui_action.json"), JSON.stringify(ui, null, 2));
fs.writeFileSync(F("insight.json"), JSON.stringify(insight, null, 2));
console.log("fixtures written:", fs.readdirSync(path.join(root, "shared", "fixtures")).join(", "));
