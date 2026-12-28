import { tileGrid } from "@/components/library/MediaTile";

/** Placeholder tiles while a grid loads, so "loading" never reads as "empty". */
export function SkeletonGrid({ count = 12 }: { count?: number }) {
  return (
    <div className={tileGrid} aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-52 animate-pulse rounded-[14px] border border-border-subtle bg-bg-surface" />
      ))}
    </div>
  );
}
