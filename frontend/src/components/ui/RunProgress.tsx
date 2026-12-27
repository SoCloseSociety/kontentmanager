import { Button } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { formatBytes } from "@/lib/format";

type Running = { done: number; total: number; bytes_done: number; bytes_total: number };

export function RunProgress({ label, run, onStop, stopping }: { label: string; run: Running; onStop: () => void; stopping: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
        <span>{label} en cours</span>
        <Button variant="ghost" disabled={stopping} onClick={onStop}>
          {stopping ? "Arrêt..." : "Arrêter"}
        </Button>
      </div>
      <ProgressBar label={label} value={run.bytes_done} total={run.bytes_total} />
      <span className="font-mono text-xs text-text-muted">
        {run.total ? `${run.done}/${run.total} · ${formatBytes(run.bytes_done)} / ${formatBytes(run.bytes_total)}` : "préparation"}
      </span>
    </div>
  );
}
