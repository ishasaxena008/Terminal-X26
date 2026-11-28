// Placeholder shell from Person 1's skeleton. Person 5 owns web/src/app and replaces this.
// It proves the pipeline: GET /api/state renders, and /ws events show up live.
import { useEffect, useState } from "react";

const API = import.meta.env.VITE_API_URL || "";

export default function App() {
  const [state, setState] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API}/api/state`).then((r) => r.json()).then(setState).catch((e) => setErr(String(e)));
    const wsUrl = (API || window.location.origin).replace(/^http/, "ws") + "/ws";
    const ws = new WebSocket(wsUrl);
    ws.onmessage = (m) => setEvents((ev) => [JSON.parse(m.data), ...ev].slice(0, 30));
    return () => ws.close();
  }, []);

  return (
    <div className="p-8 space-y-6">
      <h1 className="text-3xl font-bold">SignalGrid · <span className="text-accent">Priya's Café</span></h1>
      {err && <div className="text-danger">Backend offline: {err}</div>}
      {state && (
        <div className="bg-panel border border-line rounded-xl p-4">
          {state.competitors.length} competitors · {state.grid.products.length} products · {state.threats.length} threats
        </div>
      )}
      <div className="bg-panel border border-line rounded-xl p-4 font-mono text-sm space-y-1">
        <div className="text-slate-400">live /ws events</div>
        {events.map((e, i) => (
          <div key={i}><span className="text-accent">{e.type}</span> {JSON.stringify(e.payload).slice(0, 140)}</div>
        ))}
      </div>
    </div>
  );
}
