import type { ReactNode } from "react";

import { formatBytes, plural } from "@/lib/format";

/** Stays in view while its day scrolls by, so a long card never loses its dates. */
export function DayHeading({ label, count, bytes, partial, action }: { label: string; count: number; bytes: number; partial?: boolean; action?: ReactNode }) {
  return (
    <div className="sticky top-0 z-10 -mx-1 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 bg-bg-void/95 px-1 py-1.5">
      <h2 className="font-semibold">{label}</h2>
      <span className="text-sm text-text-secondary">
        {partial && "au moins "}
        {plural(count, "fichier")} · {formatBytes(bytes)}
      </span>
      {action && <span className="ml-auto">{action}</span>}
    </div>
  );
}
