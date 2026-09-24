export default function Skeleton({ className = '', height = 16 }) {
  return (
    <div
      className={`shimmer rounded-md ${className}`}
      style={{ height }}
    />
  )
}

export function SkeletonCard({ rows = 3 }) {
  return (
    <div className="card p-5 space-y-3 animate-fade-in">
      <Skeleton height={20} className="w-1/3" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} height={14} className={i === rows - 1 ? 'w-2/3' : 'w-full'} />
      ))}
    </div>
  )
}
