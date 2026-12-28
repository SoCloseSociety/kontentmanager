import { RotateCcw, X } from "lucide-react";
import { useState } from "react";

import { Compare } from "@/components/compression/Compare";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useCancelCompression, useEnqueueCompression } from "@/hooks/queries/useCompression";
import type { CompressionJob } from "@/lib/api-types";

const STATUS: Record<CompressionJob["status"], { label: string; tone: "default" | "accent" | "success" | "danger" }> = {
  queued: { label: "En attente", tone: "default" },
  running: { label: "En cours", tone: "accent" },
  completed: { label: "Terminé", tone: "success" },
  failed: { label: "Échec", tone: "danger" },
  cancelled: { label: "Annulé", tone: "default" },
};

export function JobCard({ job: j, retry }: { job: CompressionJob; retry: boolean }) {
  const cancel = useCancelCompression();
  const enqueue = useEnqueueCompression();
  const [details, setDetails] = useState(false);
  const name = j.source_name ?? "Fichier retiré";
  // A second try would end the same way.
  const noGain = !!j.error_message?.startsWith("aucun gain");

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold" title={name}>{name}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS[j.status].tone}>
            {STATUS[j.status].label}
            {j.status === "running" && j.percent != null && ` ${Math.round(j.percent)} %`}
          </Badge>
          {(j.status === "queued" || j.status === "running") && (
            <Button
              variant="ghost"
              className="px-2"
              onClick={() => cancel.mutate(j.id)}
              disabled={cancel.isPending}
              aria-label={`Annuler la compression de ${j.source_name ?? j.id}`}
              title="Annuler"
            >
              <X size={15} />
            </Button>
          )}
          {retry && j.source_name && !noGain && (
            <Button
              variant="secondary"
              disabled={enqueue.isPending}
              onClick={() => enqueue.mutate({ file_id: j.source_file_id, preset: j.preset ?? "balanced" })}
              aria-label={`Réessayer la compression de ${name}`}
            >
              <RotateCcw size={15} /> Réessayer
            </Button>
          )}
        </div>
      </div>
      {j.status === "running" && <ProgressBar label={`Compression de ${name}`} value={j.percent ?? 0} total={100} />}
      {j.status === "completed" && !!j.size_before && j.size_after != null && <Compare before={j.size_before} after={j.size_after} />}
      {j.status === "failed" && (
        <div className="flex flex-col items-start gap-1 text-sm">
          <p className="text-text-secondary">
            {noGain ? "La version H.265 était plus lourde : elle n'a pas été gardée." : "La version légère n'a pas pu être créée."} L'original est intact.
          </p>
          {j.error_message && !noGain && (
            <button onClick={() => setDetails(!details)} aria-expanded={details} className="min-h-6 text-xs text-text-secondary underline-offset-2 hover:text-accent hover:underline">
              {details ? "Voir moins" : "Voir plus : la cause"}
            </button>
          )}
          {details && <p className="max-w-full rounded-[10px] bg-bg-surface p-3 font-mono text-xs text-danger [overflow-wrap:anywhere]">{j.error_message}</p>}
        </div>
      )}
    </Card>
  );
}
