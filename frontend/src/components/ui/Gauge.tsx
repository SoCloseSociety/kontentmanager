import { formatBytes } from "@/lib/format";

/** How full a disk is. `adding` previews what the current selection would take. */
export function Gauge({ free, total, adding = 0 }: { free: number | null; total: number | null; adding?: number }) {
  if (free == null || !total) return null;
  const used = ((total - free) / total) * 100;
  const extra = Math.min(100 - used, (adding / total) * 100);
  const tight = adding > free || (free - adding) / total < 0.1;
  return (
    <div
      role="meter"
      aria-label="Espace utilisé"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used)}
      title={`${formatBytes(free)} libres sur ${formatBytes(total)}`}
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-bg-hover"
    >
      <span className={tight ? "bg-warning" : "bg-text-muted"} style={{ width: `${used}%` }} />
      {adding > 0 && <span className="bg-accent" style={{ width: `${Math.max(extra, 1)}%` }} />}
    </div>
  );
}
