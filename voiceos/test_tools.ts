// CLI test: starts server.ts the way VoiceOS does (stdio) and calls EVERY tool against the real backend.
//   API_URL=http://localhost:8000 API_TOKEN=devtoken bun test_tools.ts
// WARNING: it runs the demo scenario and calls /api/reset at the end (clean demo state). Don't run it mid-demo.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";

const API = (process.env.API_URL || "http://localhost:8000").replace(/\/+$/, "");
const TOKEN = process.env.API_TOKEN || "devtoken";
const DEMO = (process.env.DEMO_SITE_URL || "http://localhost:8200").replace(/\/+$/, "");
const direct = (method: string, path: string, body?: unknown) =>
  fetch(`${API}/api${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) }).then((r) => r.json());

const client = new Client({ name: "test", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: ["server.ts"], env: process.env as Record<string, string> }));

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  - " + detail : ""}`); if (!ok) failed++; };
async function call(name: string, args: Record<string, unknown> = {}) {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  if (r.isError) throw new Error(text);
  return JSON.parse(text);
}
const cardOk = (r: any) => {
  const b = r._voiceos_glance?.blocks;
  return Array.isArray(b) && b.length >= 1 && b.length <= 3 && b.every((x: any) => (x.rows ?? []).length <= 6 &&
    (x.rows ?? []).every((w: any) => w.title.length <= 60 && (w.subtitle ?? "").length <= 72));
};
async function step(name: string, fn: () => Promise<void>) { try { await fn(); } catch (e: any) { check(name, false, e.message); } }

// manifest and server agree on tool names
const manifest = JSON.parse(readFileSync("voiceos.integration.json", "utf8"));
const served = (await client.listTools()).tools.map((t) => t.name).sort();
const declared = manifest.tools.map((t: any) => t.name).sort();
check("manifest tools == server tools", JSON.stringify(served) === JSON.stringify(declared), served.join(","));

await step("setup: demo scenario -> scan", async () => {
  await direct("POST", "/reset");
  await fetch(`${DEMO}/admin/scenario/main`, { method: "POST" });
  const s: any = await direct("POST", "/scan/daily-grind");
  check("setup: scan found the price drop", (s.changes ?? []).some((c: any) => c.kind === "price_down"), `${(s.changes ?? []).length} changes`);
});

await step("briefing", async () => {
  const r = await call("briefing"); check("briefing: text + card", r.text?.length > 10 && cardOk(r), r.text?.slice(0, 70));
});

await step("ask (hover on Daily Grind latte)", async () => {
  await direct("POST", "/context", { element_id: "cell-daily-grind-Latte", kind: "price_cell", competitor: "daily-grind", product: "Latte", value: 3.95, label: "Daily Grind Latte $3.95" });
  const r = await call("ask", { question: "why did this drop?" });
  check("ask: mentions the price cut", /(3\.95|cut|drop|lower|4\.75|price)/i.test(r.answer), r.answer?.slice(0, 90));
  check("ask: card + sources", cardOk(r) && Array.isArray(r.sources), `${r.sources?.length ?? 0} sources`);
});

await step("show", async () => {
  const r = await call("show", { command: "show me Daily Grind over the last month" });
  check("show: ui action + toast", !!r.action && !!r.toast && cardOk(r), `${r.action}: ${r.toast}`);
  const b = await call("show", { command: "go back" }); check("show: go back", b.action === "back", b.action);
});

await step("listen on/off", async () => {
  const on = await call("listen", { on: true }); const off = await call("listen", { on: false });
  check("listen: on then off", on.on === true && off.on === false && cardOk(on));
});

await step("research", async () => {
  const r = await call("research", { name: "Pilot Coffee" });
  check("research: returns a card (ready or researching)", cardOk(r) && !!r.status, `${r.status} ${r.summary?.slice(0, 60) ?? ""}`);
});

await step("respond -> approve", async () => {
  const r = await call("respond", { option: "run the weekend promo" });
  check("respond: weekend promo for the latte", r.status === "awaiting_approval" && /weekend latte/i.test(r.label) && cardOk(r), r.label);
  const a = await call("approve");
  check("approve: approved", a.status === "approved", a.label);
});

await step("respond -> deny", async () => {
  await direct("POST", "/reset");
  await fetch(`${DEMO}/admin/scenario/reset`, { method: "POST" });
  await fetch(`${DEMO}/admin/scenario/main`, { method: "POST" });
  await direct("POST", "/scan/daily-grind");
  const r = await call("respond", { option: "hold" });
  const d = await call("deny");
  check("deny: dismissed", r.status === "awaiting_approval" && d.status === "dismissed", d.status);
});

await direct("POST", "/reset"); await fetch(`${DEMO}/admin/scenario/reset`, { method: "POST" }).catch(() => {});
await client.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
