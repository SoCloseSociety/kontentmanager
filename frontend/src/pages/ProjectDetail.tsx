import { ArrowLeft, ChevronRight, CloudUpload, FolderOpen, FolderX, HardDrive, HardDriveDownload, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { SavePath } from "@/components/cards/SavePath";
import { DayHeading } from "@/components/library/DayHeading";
import { FileTile } from "@/components/library/FileTile";
import { tileGrid } from "@/components/library/MediaTile";
import { MediaPreview } from "@/components/library/MediaPreview";
import { PrintsArt } from "@/components/projects/ProjectArt";
import { DayFolders, ProjectPlaces } from "@/components/projects/ProjectPlaces";
import { ProjectProtection } from "@/components/projects/ProjectProtection";
import { useSecondCopy } from "@/components/projects/useSecondCopy";
import { Button, buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Select } from "@/components/ui/Input";
import { Showcase } from "@/components/ui/Showcase";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useCards } from "@/hooks/queries/useCards";
import { useClients } from "@/hooks/queries/useClients";
import { useCloudStatus, useUploadProject } from "@/hooks/queries/useCloud";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useLibraryFiles, useLibraryPlaces, useLibraryStats, useProjectStats } from "@/hooks/queries/useLibrary";
import { useProject } from "@/hooks/queries/useProjects";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";
import { dayKey, groupByDay, mixLabel } from "@/lib/media-groups";
import { savePath } from "@/lib/save-path";
import { toast } from "@/lib/toast";

// Same day as the folder on disk; without a capture date the import day (stored in UTC) stands in.
const shotDay = (f: FileRow) => f.capture_date?.slice(0, 10) ?? dayKey(new Date(`${f.ingested_at}Z`));

export function ProjectDetail() {
  const { id = "" } = useParams<{ id: string }>();
  // Keyed by project: a disk or a cloud picked for one project must not carry over to another.
  return <ProjectHub key={id} id={id} />;
}

function ProjectHub({ id }: { id: string }) {
  const { data: project, isError } = useProject(id);
  const { data: clients = [] } = useClients();
  const { data: cards = [] } = useCards();
  const { files, isPending, isPlaceholderData, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId: id, sort: "capture" });
  const { data: stats } = useLibraryStats(id);
  const { data: allStats = [] } = useProjectStats();
  const { data: where } = useLibraryPlaces();
  const { data: destinations = [] } = useDestinations(id);
  const { next } = useSecondCopy(id, files);
  const cloud = useCloudStatus();
  const upload = useUploadProject();
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [remote, setRemote] = useState("");

  const days = useMemo(() => groupByDay(files, shotDay), [files]);
  const loading = !project || isPending || isPlaceholderData;
  const empty = !loading && files.length === 0;
  const places = where?.places ?? [];
  const canUpload = cloud.data?.enabled && cloud.data.rclone_available && cloud.data.remotes.length > 0;
  const client = clients.find((c) => c.id === project?.client_id)?.name;
  const home = destinations.find((d) => d.is_backup_target && d.writable) ?? destinations[0];

  const back = (
    <Link to="/projects" className="flex w-fit items-center gap-1 text-sm text-text-secondary hover:text-accent">
      <ArrowLeft size={14} /> Projets
    </Link>
  );

  if (isError) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <EmptyState icon={FolderX} title="Projet introuvable" hint="Il a peut-être été mis à la corbeille : tu peux le restaurer depuis la page Projets." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {back}

      <Showcase
        art={<PrintsArt covers={allStats.find((s) => s.project_id === id)?.covers ?? []} color={project?.color_hex ?? null} off={empty} />}
        title={project?.name ?? "Projet"}
        actions={
          <>
            <Link to={cards.length === 1 ? `/cards/${cards[0].volume_uuid}?project=${id}` : "/cards"} className={buttonClass(!loading && next === "import" ? "primary" : "secondary")}>
              <HardDriveDownload size={15} /> Importer un support
            </Link>
            {canUpload && !empty && (
              <>
                <Select aria-label="Compte cloud" value={remote} onChange={(e) => setRemote(e.target.value)}>
                  <option value="">Choisir un cloud</option>
                  {cloud.data?.remotes.map((r) => (
                    <option key={r} value={r}>
                      {r.replace(":", "")}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  disabled={!remote || upload.isPending}
                  title={remote ? undefined : "Choisis d'abord un cloud"}
                  onClick={() =>
                    upload.mutate({ project_id: id, remote }, { onSuccess: () => toast.info("Envoi lancé, suivi dans l'Historique") })
                  }
                >
                  {upload.isPending ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />} Envoyer
                </Button>
              </>
            )}
          </>
        }
        aside={
          empty
            ? home && (
                <>
                  <div>
                    <h2 className="font-semibold">Où iront tes fichiers</h2>
                    <p className="text-sm text-text-secondary">L'import crée ces dossiers. Tu peux choisir un autre disque à ce moment-là.</p>
                  </div>
                  <SavePath disk={home} parts={savePath({ client: client ?? null, project: project?.name ?? null, days: [] })} adding={0} warning={null} />
                </>
              )
            : !loading &&
              where && (
                <>
                  <h2 className="font-semibold">Où sont tes fichiers</h2>
                  <ProjectPlaces files={files} places={places} partial={hasNextPage} />
                </>
              )
        }
      >
        {client && <span className="block [overflow-wrap:anywhere]">{client}</span>}
        {empty ? "Encore vide." : stats && `${plural(stats.count, "fichier")} · ${formatBytes(stats.total_bytes)}`}
        {stats && stats.count > 0 && <span className="block">{mixLabel(stats.by_category)}</span>}
        {project?.description && <span className="mt-2 block [overflow-wrap:anywhere]">{project.description}</span>}
      </Showcase>

      {!loading && files.length > 0 && <ProjectProtection projectId={id} files={files} />}

      {loading ? (
        <SkeletonGrid />
      ) : files.length === 0 ? (
        cards.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Prêts à importer</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
              {cards.map((c) => (
                <Link key={c.volume_uuid} to={`/cards/${c.volume_uuid}?project=${id}`} className="flex min-w-0 items-center gap-3 rounded-[14px] border border-border-subtle bg-bg-deep p-4 transition-colors hover:border-accent">
                  <HardDrive size={18} className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{c.volume_name ?? "Support"}</span>
                    <span className="block text-sm text-text-secondary">{c.size_bytes ? formatBytes(c.size_bytes) : "Voir le contenu"}</span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-text-muted" />
                </Link>
              ))}
            </div>
          </section>
        ) : (
          <EmptyState
            icon={FolderOpen}
            title="Aucun support branché"
            hint="Branche une carte, une clé ou un SSD, puis choisis ce projet au moment d'importer."
          />
        )
      ) : (
        days.map((g, i) => (
          <section key={g.key} className="flex flex-col gap-2">
            {/* The last day may continue on the next page: do not announce a total we do not have. */}
            <DayHeading label={g.label} count={g.items.length} bytes={g.bytes} partial={hasNextPage && i === days.length - 1} />
            <DayFolders files={g.items} places={places} />
            <div className={tileGrid}>
              {g.items.map((f) => (
                <FileTile key={f.id} file={f} onOpen={() => setPreview(f)} />
              ))}
            </div>
          </section>
        ))
      )}

      {hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
            Charger plus
          </Button>
        </div>
      )}

      {preview && <MediaPreview file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
