import { formatBytes } from "@/lib/format";

/** Two bars on one scale: the difference is seen before it is read. */
export function Compare({ before, after }: { before: number; after: number }) {
  const top = Math.max(before, after, 1);
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-xs">
      {([["Original", before, "bg-text-muted"], ["H.265", after, "bg-accent"]] as const).map(([label, size, tone]) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="h-2 overflow-hidden rounded-full bg-bg-hover">
            <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(1, (size / top) * 100)}%` }} />
          </dd>
          <dd className="font-mono">{formatBytes(size)}</dd>
        </div>
      ))}
    </dl>
  );
}
