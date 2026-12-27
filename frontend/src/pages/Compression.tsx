import { Pause, Play, X, Zap } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  useCancelCompression,
  useCompressionJobs,
  useCompressionPaused,
  useSetCompressionPaused,
} from "@/hooks/queries/useCompression";
import type { CompressionJob } from "@/lib/api-types";
import { formatBytes } from "@/lib/format";

const STATUS: Record<CompressionJob["status"], { label: string; tone: "default" | "cyan" | "success" | "danger" }> = {
  queued: { label: "En attente", tone: "default" },
  running: { label: "En cours", tone: "cyan" },
  completed: { label: "Terminé", tone: "success" },
  failed: { label: "Échec", tone: "danger" },
  cancelled: { label: "Annulé", tone: "default" },
};

function saving(j: CompressionJob): string | null {
  if (!j.size_before || j.size_after == null) return null;
  const pct = Math.round((1 - j.size_after / j.size_before) * 100);
  return `${formatBytes(j.size_before)} -> ${formatBytes(j.size_after)} (-${pct} %)`;
}

export function Compression() {
  const { data: jobs = [], isPending } = useCompressionJobs();
  const { data: state } = useCompressionPaused();
  const setPaused = useSetCompressionPaused();
  const cancel = useCancelCompression();
  const paused = state?.paused ?? false;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Compression</h1>
          <p className="text-sm text-text-secondary">
            Réencode tes vidéos H.264 en H.265 pour gagner de la place. L'original n'est jamais modifié ni supprimé ;
            les formats de tournage (ProRes, DNx, BRAW, R3D, 360) sont protégés.
          </p>
        </div>
        <Button variant="secondary" disabled={!state || setPaused.isPending} onClick={() => setPaused.mutate(!paused)}>
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {paused ? "Reprendre la file" : "Suspendre la file"}
        </Button>
      </header>

      {paused && (
        <Card className="border-warning/30 bg-warning/5 py-3 text-sm text-warning">
          File suspendue : la compression en cours se termine, les suivantes attendent.
        </Card>
      )}

      <div className="flex flex-col gap-2">
        {!isPending && jobs.length === 0 && (
          <EmptyState
            icon={Zap}
            title="Aucune compression"
            hint="Ouvre une vidéo dans la Librairie ou un projet, choisis un réglage, puis Compresser."
          />
        )}
        {jobs.map((j) => (
          <Card key={j.id} className="flex flex-col gap-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-40 truncate font-display text-sm">
                {j.source_name ?? "Fichier retiré"}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-text-muted">{saving(j) ?? formatBytes(j.size_before)}</span>
                <Badge tone={STATUS[j.status].tone}>
                  {STATUS[j.status].label}
                  {j.status === "running" && j.percent != null && ` ${Math.round(j.percent)} %`}
                </Badge>
                {(j.status === "queued" || j.status === "running") && (
                  <button
                    onClick={() => cancel.mutate(j.id)}
                    disabled={cancel.isPending}
                    aria-label={`Annuler la compression de ${j.source_name ?? j.id}`}
                    title="Annuler"
                    className="text-text-muted hover:text-danger"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            </div>
            {j.status === "running" && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-glow to-cyan-glow transition-[width] duration-500"
                  style={{ width: `${Math.max(2, j.percent ?? 0)}%` }}
                />
              </div>
            )}
            {j.error_message && <p className="text-xs text-danger [overflow-wrap:anywhere]">{j.error_message}</p>}
          </Card>
        ))}
      </div>
    </div>
  );
}
