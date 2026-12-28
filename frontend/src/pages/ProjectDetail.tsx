import { ArrowLeft, CloudUpload, FolderOpen, HardDrive, HardDriveDownload, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { FileTile } from "@/components/library/FileTile";
import { tileGrid } from "@/components/library/MediaTile";
import { MediaPreview } from "@/components/library/MediaPreview";
import { ProjectCover } from "@/components/projects/ProjectCover";
import { ProjectProtection } from "@/components/projects/ProjectProtection";
import { Button, buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Select } from "@/components/ui/Input";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useCards } from "@/hooks/queries/useCards";
import { useClients } from "@/hooks/queries/useClients";
import { useCloudStatus, useUploadProject } from "@/hooks/queries/useCloud";
import { useLibraryFiles, useLibraryStats, useProjectStats } from "@/hooks/queries/useLibrary";
import { useProject } from "@/hooks/queries/useProjects";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";
import { toast } from "@/lib/toast";

// Group files by the folder that holds them, so the user sees where each batch lives on disk.
function folderOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i >= 0 ? p.slice(0, i) : p;
}

export function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: project } = useProject(id);
  const { data: clients = [] } = useClients();
  const { data: cards = [] } = useCards();
  const { files, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId: id });
  const { data: stats } = useLibraryStats(id);
  const { data: allStats = [] } = useProjectStats();
  const cloud = useCloudStatus();
  const upload = useUploadProject();
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [remote, setRemote] = useState("");

  const canUpload = cloud.data?.enabled && cloud.data.rclone_available && cloud.data.remotes.length > 0;
  const client = clients.find((c) => c.id === project?.client_id)?.name;
  const importLink = (
    <Link to={cards.length === 1 ? `/cards/${cards[0].volume_uuid}` : "/cards"} className={buttonClass(files.length === 0 ? "primary" : "secondary")}>
      <HardDriveDownload size={15} /> Importer un support
    </Link>
  );

  const byFolder = new Map<string, FileRow[]>();
  for (const f of files) {
    const k = folderOf(f.dest_path);
    byFolder.set(k, [...(byFolder.get(k) ?? []), f]);
  }

  return (
    <div className="flex flex-col gap-6">
      <Link to="/projects" className="flex w-fit items-center gap-1 text-sm text-text-secondary hover:text-accent">
        <ArrowLeft size={14} /> Projets
      </Link>

      <header className="overflow-hidden rounded-[14px] border border-border-subtle bg-bg-deep md:grid md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <ProjectCover covers={allStats.find((s) => s.project_id === id)?.covers ?? []} color={project?.color_hex ?? null} className="h-44 md:h-full md:min-h-44" />
        <div className="flex min-w-0 flex-col justify-between gap-4 p-5">
          <div className="min-w-0">
            {client && <div className="text-sm text-text-secondary [overflow-wrap:anywhere]">{client}</div>}
            <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{project?.name ?? "Projet"}</h1>
            <p className="mt-1 text-sm text-text-secondary">
              {plural(stats?.count ?? files.length, "fichier")} · {formatBytes(stats?.total_bytes ?? 0)}
            </p>
            {project?.description && <p className="mt-2 text-sm text-text-secondary [overflow-wrap:anywhere]">{project.description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {importLink}
            {canUpload && id && (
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
                  onClick={() =>
                    upload.mutate({ project_id: id, remote }, { onSuccess: () => toast.info("Envoi lancé, suivi dans l'Historique") })
                  }
                >
                  {upload.isPending ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} />} Envoyer
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      {id && files.length > 0 && <ProjectProtection key={id} projectId={id} folders={[...byFolder.keys()]} />}

      {isPending ? (
        <SkeletonGrid />
      ) : files.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Projet vide"
          hint="Branche une carte, une clé ou un SSD, puis choisis ce projet au moment d'importer."
        />
      ) : (
        [...byFolder.entries()].map(([folder, items]) => (
          <section key={folder} className="flex flex-col gap-3">
            <h2 className="flex min-w-0 items-center gap-2 text-sm" title={folder}>
              <HardDrive size={15} className="shrink-0 text-text-muted" />
              <span className="min-w-0 truncate font-semibold">{folder.split("/").slice(-2).join(" / ")}</span>
              <span className="shrink-0 text-text-secondary">{plural(items.length, "fichier")}</span>
            </h2>
            <div className={tileGrid}>
              {items.map((f) => (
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
