// SignalGrid VoiceOS integration: local-mcp server (stdio). Person 4.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { api, row, textResult, clip } from "./lib.ts";

const server = new McpServer({ name: "signalgrid", version: "0.1.0" });

server.registerTool(
  "briefing",
  {
    title: "Morning briefing",
    description:
      'Use when the user asks what changed, what happened overnight, for a briefing, a summary, or an update on their competitors, e.g. "what changed overnight?" or "brief me". Read-only.',
    inputSchema: {},
  },
  async () => {
    const b = await api("GET", "/briefing", "briefing");
    const sentences: string[] = (b.sentences?.length ? b.sentences : [b.text]).filter(Boolean).slice(0, 5);
    return textResult({ text: b.text, sentences }, [
      { type: "header", title: "SignalGrid briefing", trailing: "last 24h" },
      { type: "list", rows: sentences.slice(0, 6).map((s) => row(s)) },
    ]);
  },
);

await server.connect(new StdioServerTransport());
console.error("[signalgrid] MCP server ready");
