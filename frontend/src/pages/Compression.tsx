import { Images, Pause, Play, X, Zap } from "lucide-react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHead } from "@/components/ui/PageHead";
import { ProgressBar } from "@/components/ui/ProgressBar";
import {
  useCancelCompression,
  useCompressionJobs,
  useCompressionPaused,
  useSetCompressionPaused,
} from "@/hooks/queries/useCompression";
import type { CompressionJob } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

const STATUS: Record<CompressionJob["status"], { label: string; tone: "default" | "accent" | "success" | "danger" }> = {
  queued: { label: "En attente", tone: "default" },
  running: { label: "En cours", tone: "accent" },
  completed: { label: "Terminé", tone: "success" },
  failed: { label: "Échec", tone: "danger" },
  cancelled: { label: "Annulé", tone: "default" },
};

export function Compression() {
  const { data: jobs = [], isPending } = useCompressionJobs();
  const { data: state } = useCompressionPaused();
  const setPaused = useSetCompressionPaused();
  const cancel = useCancelCompression();
  const paused = state?.paused ?? false;

  const done = jobs.filter((j) => j.status === "completed" && j.size_before && j.size_after != null);
  const before = done.reduce((n, j) => n + (j.size_before ?? 0), 0);
  const after = done.reduce((n, j) => n + (j.size_after ?? 0), 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        title="Compression"
        action={
          jobs.length > 0 && (
            <Button variant="secondary" disabled={!state || setPaused.isPending} onClick={() => setPaused.mutate(!paused)}>
              {paused ? <Play size={15} /> : <Pause size={15} />}
              {paused ? "Reprendre" : "Mettre en pause"}
            </Button>
          )
        }
      >
        Une version H.265 plus légère, à côté de l'original qui n'est jamais touché. Les formats de tournage sont protégés.
      </PageHead>

      {paused && <Card className="border-warning/40 text-sm text-warning">En pause : la vidéo en cours se termine, les suivantes attendent.</Card>}

      {done.length > 0 && (
        <section className="vitrine flex flex-col gap-4 rounded-[14px] border border-border-subtle p-5">
          <div>
            <div className="text-3xl font-semibold tracking-tight">-{Math.round((1 - after / before) * 100)} %</div>
            <div className="text-sm text-text-secondary">
              en moyenne sur {plural(done.length, "vidéo")}
            </div>
          </div>
          <Compare before={before} after={after} />
        </section>
      )}

      {!isPending && jobs.length === 0 && (
        <EmptyState
          icon={Zap}
          title="Aucune compression"
          hint="Ouvre une vidéo dans la Librairie, choisis un réglage, puis Compresser."
          action={<Link to="/library" className={buttonClass("primary")}><Images size={15} /> Choisir une vidéo</Link>}
        />
      )}

      <div className="flex flex-col gap-3">
        {jobs.map((j) => (
          <Card key={j.id} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-40 truncate text-sm font-semibold" title={j.source_name ?? undefined}>
                {j.source_name ?? "Fichier retiré"}
              </div>
              <div className="flex items-center gap-2">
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
              </div>
            </div>
            {j.status === "running" && <ProgressBar label="Compression" value={j.percent ?? 0} total={100} />}
            {j.status === "completed" && j.size_before && j.size_after != null && <Compare before={j.size_before} after={j.size_after} />}
            {j.error_message && <p className="text-sm text-danger [overflow-wrap:anywhere]">{j.error_message}</p>}
          </Card>
        ))}
      </div>
    </div>
  );
}

/** Two bars on one scale: the saving is seen before it is read. */
function Compare({ before, after }: { before: number; after: number }) {
  const top = Math.max(before, after, 1);
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-xs">
      {([["Original", before, "bg-text-muted"], ["H.265", after, "bg-accent"]] as const).map(([label, size, tone]) => (
        <div key={label} className="contents">
          <dt className="text-text-secondary">{label}</dt>
          <dd className="h-2 overflow-hidden rounded-full bg-bg-hover">
            <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(1, (size / top) * 100)}%` }} />
          </dd>
          <dd className="font-mono">{formatBytes(size)}</dd>
        </div>
      ))}
    </dl>
  );
}
