// Shared helpers for the SignalGrid VoiceOS integration (Person 4).
// Every backend call sends X-Source: voiceos + Bearer token, with an 8 s timeout.

export const API_URL = (process.env.API_URL || "http://localhost:8000").replace(/\/+$/, "");
export const API_TOKEN = process.env.API_TOKEN || "devtoken";

export async function api(method: "GET" | "POST", path: string, tool: string, body?: unknown): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_TOKEN}`,
        "X-Source": "voiceos",
        "X-Tool": tool,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e: any) {
    throw new Error(`SignalGrid backend not reachable at ${API_URL} (${e?.name === "TimeoutError" ? "timed out after 8s" : e?.message})`);
  }
  if (!res.ok) throw new Error(`SignalGrid ${path} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// ---- result cards (format from docs.voiceos.com result-cards: { _voiceos_glance: { blocks } }, 1-3 blocks) ----
export function glanceResult(blocks: unknown[]) {
  if (blocks.length < 1 || blocks.length > 3) throw new Error("a glance card needs 1-3 blocks");
  return { _voiceos_glance: { blocks } };
}

/** Over-cap strings are DROPPED by VoiceOS, not truncated, so we cut them ourselves. */
export function clip(s: string, max: number): string {
  s = (s ?? "").replace(/\s+/g, " ").trim();
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}

/** Split a sentence over a row's title (<=60) and subtitle (<=72) at a word boundary. */
export function row(sentence: string, trailing?: string) {
  const s = sentence.replace(/\s+/g, " ").trim();
  if (s.length <= 60) return { title: s, ...(trailing ? { trailing } : {}) };
  let cut = s.lastIndexOf(" ", 59);
  if (cut < 20) cut = 59;
  return { title: s.slice(0, cut), subtitle: clip(s.slice(cut).trim(), 72), ...(trailing ? { trailing } : {}) };
}

export function textResult(data: Record<string, unknown>, blocks?: unknown[]) {
  const payload = blocks ? { ...data, ...glanceResult(blocks) } : data;
  return { content: [{ type: "text" as const, text: JSON.stringify(payload) }] };
}
