import { useDestinations } from "@/hooks/queries/useIngest";
import { useBackupRuns, useIntegrityCheck, useProtection } from "@/hooks/queries/useProtection";
import type { Destination, FileRow } from "@/lib/api-types";
import { missingSpace } from "@/lib/save-path";

const volumeOf = (path: string) => (path.startsWith("/Volumes/") ? path.split("/", 3).join("/") : "");

/** Where the project's second copy stands, and which single step the page should push. */
export function useSecondCopy(projectId: string, files: FileRow[]) {
  const { data: info } = useProtection(projectId);
  const { data: destinations = [] } = useDestinations(projectId);
  const { data: backups = [] } = useBackupRuns();
  const { data: check } = useIntegrityCheck();

  const elsewhere = (d: Destination) => files.filter((f) => volumeOf(f.dest_path) !== volumeOf(d.path));
  /** At least this much would be written there: only the files loaded so far are counted. */
  const needed = (d: Destination) => elsewhere(d).reduce((n, f) => (f.protected ? n : n + f.size_bytes), 0);
  const lacks = (d: Destination) => missingSpace(d, needed(d));

  // The disk that already holds everything cannot also hold the second copy.
  const targets = destinations.filter((d) => d.writable && elsewhere(d).length > 0);
  const roomy = targets.filter((d) => lacks(d) === 0);
  const backup = backups.find((r) => r.project_id === projectId);
  const safe = !!info && info.protected === info.total;
  const damaged = check?.project_id === projectId && check.problems.some((p) => p.where === "library");
  const next: "repair" | "copy" | "import" = damaged
    ? "repair"
    : info && info.total > 0 && !safe && roomy.length > 0 && backup?.status !== "running"
      ? "copy"
      : "import";

  return { info, safe, backup, targets, roomy, needed, lacks, next };
}
