import { useCards } from "@/hooks/queries/useCards";
import { useCompressionJobs } from "@/hooks/queries/useCompression";
import { useImportRuns } from "@/hooks/queries/useIngest";
import { useBackupRuns, useIntegrityCheck } from "@/hooks/queries/useProtection";

export type Activity = { id: string; label: string; percent: number; to: string };

const ratio = (done: number, total: number) => (total > 0 ? Math.min(100, (done / total) * 100) : 0);

/** Everything running in the background, whichever page started it. */
export function useActivities(): Activity[] {
  const { data: cards = [] } = useCards();
  const { data: runs = [] } = useImportRuns();
  const { data: backups = [] } = useBackupRuns();
  const { data: check } = useIntegrityCheck();
  const { data: jobs = [] } = useCompressionJobs();
  const out: Activity[] = [];
  for (const r of runs) {
    if (r.status !== "running" && r.clear_status !== "running") continue;
    const name = cards.find((c) => c.volume_uuid === r.volume_uuid)?.volume_name ?? "support";
    const importing = r.status === "running";
    out.push({
      id: r.id,
      label: importing ? `Import ${name}` : `Libération ${name}`,
      percent: importing ? ratio(r.progress.bytes_done, r.progress.bytes_total) : 0,
      to: `/cards/${r.volume_uuid}`,
    });
  }
  for (const b of backups) {
    if (b.status === "running") {
      out.push({ id: b.id, label: "Deuxième copie", percent: ratio(b.bytes_done, b.bytes_total), to: `/projects/${b.project_id}` });
    }
  }
  if (check?.status === "running") {
    const to = check.project_id ? `/projects/${check.project_id}` : "/settings#integrite";
    out.push({ id: check.id, label: "Contrôle", percent: ratio(check.bytes_done, check.bytes_total), to });
  }
  const job = jobs.find((j) => j.status === "running");
  if (job) out.push({ id: job.id, label: "Compression", percent: job.percent ?? 0, to: "/compression" });
  return out;
}
