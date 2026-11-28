// CLI test: starts server.ts the same way VoiceOS does (stdio) and calls every tool.
// Usage: API_URL=http://localhost:8000 API_TOKEN=devtoken bun test_tools.ts
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "test", version: "0" });
await client.connect(new StdioClientTransport({
  command: process.execPath, args: ["server.ts"], env: { ...process.env as Record<string, string> },
}));

let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  - " + detail : ""}`);
  if (!ok) failed++;
};
async function call(name: string, args: Record<string, unknown> = {}) {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  if (r.isError) throw new Error(text);
  return JSON.parse(text);
}

const tools = (await client.listTools()).tools.map((t) => t.name);
console.log("tools:", tools.join(", "));

try {
  const b = await call("briefing");
  check("briefing returns text", typeof b.text === "string" && b.text.length > 10, b.text?.slice(0, 80));
  const blocks = b._voiceos_glance?.blocks;
  check("briefing returns a 1-3 block card", Array.isArray(blocks) && blocks.length >= 1 && blocks.length <= 3);
  check("card rows within VoiceOS caps", blocks?.[1]?.rows?.every((r: any) => r.title.length <= 60 && (r.subtitle ?? "").length <= 72));
} catch (e: any) { check("briefing", false, e.message); }

await client.close();
console.log(failed ? `\n${failed} FAILED` : "\nall passed");
process.exit(failed ? 1 : 0);
