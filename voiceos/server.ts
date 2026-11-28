// SignalGrid VoiceOS integration: local-mcp server (stdio). Person 4.
// Tool names/descriptions here must match voiceos.integration.json (test_tools checks the names).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { api, row, textResult, clip } from "./lib.ts";

const server = new McpServer({ name: "signalgrid", version: "0.1.0" });
const header = (title: string, trailing?: string) => ({ type: "header", title: clip(title, 60), ...(trailing ? { trailing: clip(trailing, 24) } : {}) });
const listOf = (sentences: string[], max = 4) => ({ type: "list", rows: sentences.filter(Boolean).slice(0, max).map((s) => row(s)) });

// ---- ask: answer + sources ----
server.registerTool("ask", {
  title: "Ask the analyst",
  description: "Use when the user asks a question about their competitors, prices, or what they are hovering over, e.g. \"why did this drop?\". Read-only.",
  inputSchema: { question: z.string() },
}, async ({ question }) => {
  const a = await api("POST", "/ask", "ask", { question });
  const sources: { type: string; id: unknown; label: string }[] = a.sources ?? [];
  const blocks: unknown[] = [header("SignalGrid", "answer"), listOf(String(a.answer).split(/(?<=[.!?])\s+/), 3)];
  if (sources.length) blocks.push({ type: "list", rows: sources.slice(0, 3).map((s) => ({ title: clip(s.label, 60), trailing: clip(s.type, 16) })) });
  return textResult({ answer: a.answer, sources }, blocks);
});

// ---- show: dashboard commands ----
server.registerTool("show", {
  title: "Control the dashboard",
  description: "Use when the user wants to change what the dashboard shows: \"show me Daily Grind over the last month\", \"go back\", \"full screen the chart\". Read-only.",
  inputSchema: { command: z.string() },
}, async ({ command }) => {
  const u = await api("POST", "/ui", "show", { command });
  return textResult({ action: u.action, params: u.params, toast: u.toast }, [header("Dashboard", u.action), listOf([u.toast], 1)]);
});

// ---- research: mention -> poll for the research card ----
server.registerTool("research", {
  title: "Research a business",
  description: "Use when the user asks to look into or research a specific café or bakery by name. Read-only.",
  inputSchema: { name: z.string() },
}, async ({ name }) => {
  await api("POST", "/mentions", "research", { text: `look into ${name}`, source: "dictation" });
  const want = name.toLowerCase().trim();
  let card: any = null;
  for (let i = 0; i < 10; i++) {                       // up to ~10 s; cached results return on the first poll
    const cards: any[] = await api("GET", "/research", "research");
    card = cards.find((c) => c.name.toLowerCase().includes(want) || want.includes(c.name.toLowerCase())) ?? null;
    if (card && card.status !== "researching") break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (!card || card.status === "researching") {
    return textResult({ status: "researching", name }, [header(`Looking into ${name}`, "researching"), listOf(["The research card will appear on your dashboard in a moment."], 1)]);
  }
  const lines = [card.summary, card.distance_m != null ? `${card.distance_m} m from your café` : "", card.news?.[0]?.headline ? `News: ${card.news[0].headline}` : ""];
  return textResult({ name: card.name, status: card.status, summary: card.summary, distance_m: card.distance_m, news: card.news },
    [header(`🎧 ${card.name}`, card.status === "not_found" ? "not found" : "researched"), listOf(lines, 3)]);
});

// ---- listen on/off ----
server.registerTool("listen", {
  title: "Listening mode",
  description: "Use when the user says start listening or stop listening.",
  inputSchema: { on: z.boolean() },
}, async ({ on }) => {
  const r = await api("POST", "/listen", "listen", { on });
  return textResult({ on: r.on }, [header("SignalGrid", r.on ? "listening" : "off"),
    listOf([r.on ? "Listening is ON. Say 'stop listening' to turn it off." : "Listening is OFF. Nothing is being captured."], 1)]);
});

// ---- briefing ----
server.registerTool("briefing", {
  title: "Morning briefing",
  description: "Use when the user asks what changed, what happened overnight, or for a briefing. Read-only.",
  inputSchema: {},
}, async () => {
  const b = await api("GET", "/briefing", "briefing");
  const sentences: string[] = (b.sentences?.length ? b.sentences : [b.text]).filter(Boolean).slice(0, 5);
  return textResult({ text: b.text, sentences }, [header("SignalGrid briefing", "last 24h"), { type: "list", rows: sentences.slice(0, 6).map((s) => row(s)) }]);
});

// ---- respond: pick an option -> awaiting approval ----
server.registerTool("respond", {
  title: "Choose a response",
  description: "Use when the user picks a suggested response: \"run the weekend promo\", \"match it\", \"hold\". Only prepares a draft; nothing changes until approved.",
  inputSchema: { option: z.string() },
}, async ({ option }) => {
  const a = await api("POST", "/actions/select", "respond", { option_text: option });
  const d = a.draft ?? {};
  const lines = [a.label, d.new_price != null ? `New price: $${Number(d.new_price).toFixed(2)}${d.product ? " for " + d.product : ""}` : "", "Say \"approve\" to apply, or \"deny\"."];
  return textResult({ action_id: a.id, kind: a.kind, label: a.label, status: a.status, draft: d },
    [header("Approval needed", a.kind), listOf(lines, 3)]);
});

// ---- approve (confirmation in the manifest) / deny ----
server.registerTool("approve", {
  title: "Approve the pending change",
  description: "Use when the user approves the pending change: \"approve\", \"yes, do it\". Applies the prepared draft.",
  inputSchema: {},
}, async () => {
  const a = await api("POST", "/approve", "approve", {});
  return textResult({ action_id: a.id, status: a.status, label: a.label }, [header("Approved ✓", a.kind), listOf([a.label, "Your menu has been updated."], 2)]);
});

server.registerTool("deny", {
  title: "Deny the pending change",
  description: "Use when the user declines or cancels the pending change: \"deny\", \"cancel\", \"no\". Nothing changes.",
  inputSchema: {},
}, async () => {
  const a = await api("POST", "/deny", "deny", {});
  return textResult({ action_id: a.id, status: a.status }, [header("Cancelled", a.kind), listOf(["Nothing was changed."], 1)]);
});

await server.connect(new StdioServerTransport());
console.error("[signalgrid] MCP server ready");
