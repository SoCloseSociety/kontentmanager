import { Pause, Play, Zap } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { useCompressionJobs } from "@/hooks/queries/useCompression";
import { apiFetch } from "@/lib/api";

export function Compression() {
  const { data: jobs = [], refetch } = useCompressionJobs();

  const pause = async () => {
    await apiFetch("/api/compression/pause", { method: "POST" });
    refetch();
  };
  const resume = async () => {
    await apiFetch("/api/compression/resume", { method: "POST" });
    refetch();
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Compression</h1>
          <p className="text-sm text-text-secondary">
            Opt-in, non destructif, originaux préservés jusqu'à validation.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={pause}>
            <Pause size={14} /> Pause
          </Button>
          <Button variant="secondary" onClick={resume}>
            <Play size={14} /> Reprendre
          </Button>
        </div>
      </header>
      <div className="flex flex-col gap-2">
        {jobs.length === 0 && (
          <EmptyState
            icon={Zap}
            title="Aucune compression en cours"
            hint="Ouvre un fichier video dans la Librairie et lance une compression H.265 (non destructive)."
          />
        )}
        {jobs.map((j) => (
          <Card key={j.id} className="flex items-center justify-between py-3">
            <div>
              <div className="font-display text-sm">{j.job_type ?? "job"}</div>
              <div className="font-mono text-xs text-text-muted">{j.id}</div>
            </div>
            <div className="flex items-center gap-3">
              <Badge
                tone={
                  j.status === "completed"
                    ? "success"
                    : j.status === "failed"
                      ? "danger"
                      : j.status === "running"
                        ? "cyan"
                        : "default"
                }
              >
                {j.status}
              </Badge>
              {j.size_before != null && j.size_after != null && (
                <span className="font-mono text-xs text-text-muted">
                  {(j.size_before / 1024 / 1024).toFixed(1)} → {(j.size_after / 1024 / 1024).toFixed(1)} MB
                </span>
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
