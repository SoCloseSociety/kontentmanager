import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";

import { useImportRuns } from "@/hooks/queries/useIngest";
import { useBackupRuns, useIntegrityCheck } from "@/hooks/queries/useProtection";
import type { CheckRun } from "@/lib/api-types";
import { summarizeRun } from "@/lib/import-summary";
import { summarizeBackup, summarizeCheck, summarizeRepair, type Verdict } from "@/lib/protection-summary";
import { toast } from "@/lib/toast";

/** Views that reflect ingested state and must refresh once an import ends. */
const STALE_AFTER_IMPORT = ["library", "library-stats", "browse", "gallery", "card-summary", "destinations", "cards", "protection", "backup-runs", "import-history"];

/** Announce each background run once, when it ends. Runs that were already over when the window opened
 *  stay silent. A small copy can start and end between two polls, hence tracking the ended ones. */
function useAnnounce<T extends { id: string; status: string }>(runs: T[] | undefined, summarize: (run: T) => Verdict) {
  const qc = useQueryClient();
  const ended = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!runs) return;
    const over = runs.filter((r) => r.status !== "running");
    if (ended.current) {
      for (const run of over) {
        if (ended.current.has(run.id)) continue;
        const v = summarize(run);
        toast[v.tone](v.text);
        qc.invalidateQueries({ queryKey: ["protection"] });
        qc.invalidateQueries({ queryKey: ["library-stats"] });
      }
    }
    ended.current = new Set(over.map((r) => r.id));
  }, [runs, summarize, qc]);
}

const announceRepair = (run: Omit<CheckRun, "status">): Verdict =>
  summarizeRepair(run) ?? { tone: "info", text: "Réparation en cours" };

/** Follows background work from anywhere in the app and announces its end. The top bar shows it live. */
export function ImportWatcher() {
  const { data: runs = [] } = useImportRuns();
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

  const { data: backups } = useBackupRuns();
  const { data: check } = useIntegrityCheck();
  useAnnounce(backups, summarizeBackup);
  // A null check means "none yet", undefined means "not loaded".
  const checks = useMemo(() => (check === undefined ? undefined : check ? [check] : []), [check]);
  useAnnounce(checks, summarizeCheck);
  const repairs = useMemo(
    () => checks?.flatMap((c) => (c.repair_status ? [{ ...c, status: c.repair_status }] : [])),
    [checks],
  );
  useAnnounce(repairs, announceRepair);

  return null;
}
