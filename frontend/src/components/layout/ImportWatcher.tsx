import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";

import { useImportRuns } from "@/hooks/queries/useIngest";
import { summarizeRun } from "@/lib/import-summary";
import { toast } from "@/lib/toast";

/** Views that reflect ingested state and must refresh once an import ends. */
const STALE_AFTER_IMPORT = ["library", "library-stats", "browse", "gallery", "card-summary", "destinations", "cards"];

/** Follows imports from anywhere in the app: announces their end, and offers a way back to the
 *  running one when the user is on another page. */
export function ImportWatcher() {
  const { data: runs = [] } = useImportRuns();
  const { pathname } = useLocation();
  const qc = useQueryClient();
  const watching = useRef(new Set<string>());

  useEffect(() => {
    for (const run of runs) {
      if (run.status === "running") {
        watching.current.add(run.id);
      } else if (watching.current.delete(run.id)) {
        const s = summarizeRun(run);
        toast[s.tone](s.text);
        for (const key of STALE_AFTER_IMPORT) qc.invalidateQueries({ queryKey: [key] });
      }
    }
  }, [runs, qc]);

  const elsewhere = runs.filter((r) => r.status === "running" && pathname !== `/cards/${r.volume_uuid}`);
  if (elsewhere.length === 0) return null;
  return (
    <div className="fixed right-4 top-4 z-40 flex flex-col gap-2">
      {elsewhere.map((r) => (
        <Link
          key={r.id}
          to={`/cards/${r.volume_uuid}`}
          className="flex items-center gap-2 rounded-full border border-cyan-core/40 bg-bg-elevated/95 px-3 py-1.5 text-xs text-cyan-glow shadow-lg backdrop-blur-xl"
        >
          <Loader2 size={13} className="animate-spin" />
          Import {r.progress.done}/{r.progress.total || "..."}
        </Link>
      ))}
    </div>
  );
}
