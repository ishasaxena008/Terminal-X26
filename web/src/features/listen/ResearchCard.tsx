export type ResearchCardData = { name: string; status: string; summary: string; distance_m?: number | null; prices?: Array<{ product: string; price: number }>; news?: Array<{ headline: string; url?: string }>; threat_estimate?: number | null };

export function ResearchCard({ card, onTrack }: { card: ResearchCardData; onTrack?: () => void }) {
  return <article className="research-card" data-kind="research_card">
    <div className="research-card__eyebrow">🎧 You mentioned…</div>
    <h3>{card.name}</h3>
    <p>{card.summary}</p>
    {card.distance_m != null && <small>{card.distance_m}m from Priya&apos;s Café</small>}
    {card.prices?.length ? <ul>{card.prices.map((price) => <li key={`${price.product}-${price.price}`}>{price.product}: ${price.price.toFixed(2)}</li>)}</ul> : null}
    {card.news?.length ? <ul>{card.news.map((item) => <li key={item.headline}>{item.url ? <a href={item.url}>{item.headline}</a> : item.headline}</li>)}</ul> : null}
    {onTrack && <button onClick={onTrack}>Track them?</button>}
  </article>;
}
