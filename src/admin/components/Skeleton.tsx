export default function Skeleton({ label, cards = false }: { label: string; cards?: boolean }) {
  return <div role="status" className={'skeleton' + (cards ? ' skeleton-cards' : '')}>
    <span className="skeleton-label">{label}</span>
    {Array.from({ length: cards ? 3 : 5 }, (_, index) => <i key={index} aria-hidden="true" />)}
  </div>
}
