import { HardDrive, Images, Pause, Play, Video } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Compare } from "@/components/compression/Compare";
import { JobCard } from "@/components/compression/JobCard";
import { PressArt } from "@/components/compression/PressArt";
import { FileTile } from "@/components/library/FileTile";
import { MediaPreview } from "@/components/library/MediaPreview";
import { tileGrid } from "@/components/library/MediaTile";
import { Button, buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Showcase } from "@/components/ui/Showcase";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { pendingJobCount, useCompressionJobs, useCompressionPaused, useSetCompressionPaused } from "@/hooks/queries/useCompression";
import { useLibraryFiles } from "@/hooks/queries/useLibrary";
import type { CompressionJob, FileRow } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

const SHOWN = 6;
const SUGGESTED = 12;
// Refused by the compression service: nothing to gain on these.
const EFFICIENT = ["hevc", "av1", "vp9"];

const size = (files: FileRow[]) => files.reduce((n, f) => n + f.size_bytes, 0);
const codecOf = (f: FileRow) => f.codec?.toLowerCase() ?? "";

export function Compression() {
  const { data: jobs = [], isSuccess } = useCompressionJobs();
  const { data: state } = useCompressionPaused();
  const setPaused = useSetCompressionPaused();
  const library = useLibraryFiles({ category: "video" });
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [all, setAll] = useState(false);
  const paused = state?.paused ?? false;

  // Jobs come newest first: the first one seen for a video is the one that counts.
  const latest = useMemo(() => {
    const map = new Map<string, CompressionJob>();
    for (const j of jobs) if (!map.has(j.source_file_id)) map.set(j.source_file_id, j);
    return map;
  }, [jobs]);
  const running = jobs.filter((j) => j.status === "running");
  // The worker takes the oldest first.
  const queued = jobs.filter((j) => j.status === "queued").reverse();
  const past = [...latest.values()].filter((j) => j.status !== "running" && j.status !== "queued");
  const pending = pendingJobCount(jobs);
  const done = [...latest.values()].filter((j) => j.status === "completed" && j.size_before && j.size_after != null);
  const before = done.reduce((n, j) => n + (j.size_before ?? 0), 0);
  const after = done.reduce((n, j) => n + (j.size_after ?? 0), 0);

  const originals = library.files.filter((f) => !f.is_compressed);
  const ready = originals
    .filter((f) => !f.protected && !EFFICIENT.includes(codecOf(f)) && !["queued", "running", "completed"].includes(latest.get(f.id)?.status ?? ""))
    .sort((a, b) => b.size_bytes - a.size_bytes);
  const spared = originals.filter((f) => f.protected || EFFICIENT.includes(codecOf(f)));
  const noVideo = library.isSuccess && originals.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<PressArt state={paused ? "warn" : running.length ? "busy" : done.length ? "on" : "off"} ratio={before ? after / before : null} />}
        title="Compression"
        actions={
          <>
            {noVideo ? (
              <Link to="/cards" className={buttonClass("primary")}><HardDrive size={15} /> Voir les supports</Link>
            ) : (
              <Link to="/library" className={buttonClass("primary")}><Images size={15} /> Choisir une vidéo</Link>
            )}
            {(pending > 0 || paused) && (
              <Button variant="secondary" disabled={!state || setPaused.isPending} onClick={() => setPaused.mutate(!paused)}>
                {paused ? <Play size={15} /> : <Pause size={15} />}
                {paused ? "Reprendre" : "Mettre en pause"}
              </Button>
            )}
          </>
        }
        aside={
          done.length > 0 ? (
            <>
              <div>
                <p className="text-3xl font-semibold tracking-tight">-{Math.round((1 - after / before) * 100)} %</p>
                <p className="text-sm text-text-secondary">
                  {done.length > 1 ? `Le poids de tes ${done.length} versions légères, face aux originaux.` : "Le poids de ta version légère, face à l'original."}
                </p>
              </div>
              <Compare before={before} after={after} />
            </>
          ) : library.isSuccess && !noVideo ? (
            <>
              <h2 className="font-semibold">Tes vidéos</h2>
              <dl className="flex flex-col divide-y divide-border-subtle text-sm">
                <Fact label="À compresser" files={ready} partial={library.hasNextPage} />
                {spared.length > 0 && <Fact label="Protégées ou déjà légères" files={spared} partial={library.hasNextPage} />}
              </dl>
            </>
          ) : undefined
        }
        footer={paused && <p role="status" className="text-sm text-warning">En pause : la vidéo en cours se termine, les suivantes attendent.</p>}
      >
        Une version H.265 plus légère, à côté de l'original qui n'est jamais touché.
      </Showcase>

      {pending > 0 && (
        <section className="flex flex-col gap-3">
          <Heading title="En cours" detail={plural(pending, "vidéo")} />
          {[...running, ...queued].map((j) => <JobCard key={j.id} job={j} retry={false} />)}
        </section>
      )}

      {past.length > 0 && (
        <section className="flex flex-col gap-3">
          <Heading title="Résultats" detail={plural(past.length, "vidéo")} />
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,420px),1fr))] items-start gap-3">
            {(all ? past : past.slice(0, SHOWN)).map((j) => (
              <JobCard key={j.id} job={j} retry={j.status === "failed" || j.status === "cancelled"} />
            ))}
          </div>
          {past.length > SHOWN && (
            <Button variant="ghost" className="w-fit" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Voir moins" : `Voir plus (${past.length - SHOWN})`}
            </Button>
          )}
        </section>
      )}

      {library.isPending ? (
        <SkeletonGrid />
      ) : ready.length > 0 ? (
        <section className="flex flex-col gap-3">
          <Heading title="À compresser" detail="Les plus lourdes d'abord. Ouvre une vidéo pour choisir le réglage." />
          <div className={tileGrid}>
            {ready.slice(0, SUGGESTED).map((f) => <FileTile key={f.id} file={f} onOpen={() => setPreview(f)} />)}
          </div>
        </section>
      ) : (
        noVideo && isSuccess && jobs.length === 0 && (
          <EmptyState icon={Video} title="Aucune vidéo dans ta librairie" hint="Importe un support : tes vidéos à compresser apparaissent ici." />
        )
      )}

      {preview && <MediaPreview file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function Heading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3">
      <h2 className="font-semibold">{title}</h2>
      <span className="text-sm text-text-secondary">{detail}</span>
    </div>
  );
}

function Fact({ label, files, partial }: { label: string; files: FileRow[]; partial: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
      <dt className="text-text-secondary">{label}</dt>
      <dd>
        {partial && "au moins "}
        {plural(files.length, "vidéo")} · {formatBytes(size(files))}
      </dd>
    </div>
  );
}
