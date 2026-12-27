/** Placeholder tiles while a grid loads, so "loading" never reads as "empty". */
export function SkeletonGrid({ count = 12 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-44 animate-pulse rounded-2xl border border-border-subtle bg-bg-surface" />
      ))}
    </div>
  );
}
