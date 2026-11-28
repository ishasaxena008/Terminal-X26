export type TimelinePoint = { at: string; price: number; competitor: string; product: string };
export type TimelineSignal = { id?: number | string; at: string; type: "news" | "opening" | "hiring"; headline: string };

export function TimelineChart({ points, signals = [], onHover }: { points: TimelinePoint[]; signals?: TimelineSignal[]; onHover?: (point: TimelinePoint | TimelineSignal) => void }) {
  const groups = [...new Set(points.map((point) => point.competitor))];
  const max = Math.max(...points.map((point) => point.price), 1);
  return <section className="timeline" aria-label="Competitor price timeline">
    <div className="timeline__legend">{groups.map((group) => <span key={group}>{group}</span>)}</div>
    <div className="timeline__plot">
      {points.map((point) => <button key={`${point.competitor}-${point.at}`} data-hover-id={`point:${point.competitor}:${point.product}:${point.at}`} className="timeline__point" style={{ left: `${Math.min(100, Math.max(0, new Date(point.at).getTime() % 100000 / 1000))}%`, bottom: `${point.price / max * 90}%` }} title={`${point.competitor}: $${point.price.toFixed(2)}`} onMouseEnter={() => onHover?.(point)} />)}
      {signals.map((signal) => <button key={`${signal.type}-${signal.at}`} data-hover-id={`marker:signal:${signal.id ?? signal.at}`} className="timeline__signal" title={signal.headline} onMouseEnter={() => onHover?.(signal)}>{signal.type === "opening" ? "📍" : signal.type === "hiring" ? "💼" : "📰"}</button>)}
    </div>
  </section>;
}
