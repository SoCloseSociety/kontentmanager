import { ArrowLeft, CloudUpload, FolderOpen, HardDrive, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Thumb } from "@/components/library/Thumb";
import { MediaPreview } from "@/components/library/MediaPreview";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useCloudStatus, useUploadProject } from "@/hooks/queries/useCloud";
import { useLibraryFiles, useLibraryStats, useRevealFile } from "@/hooks/queries/useLibrary";
import { useProject } from "@/hooks/queries/useProjects";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";
import { toast } from "@/lib/toast";

// Group files by the folder that holds them, so the user sees where each batch lives on disk.
function folderOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i >= 0 ? p.slice(0, i) : p;
}

export function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: project } = useProject(id);
  const { files, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId: id });
  const { data: stats } = useLibraryStats(id);
  const reveal = useRevealFile();
  const cloud = useCloudStatus();
  const upload = useUploadProject();
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [remote, setRemote] = useState("");

  const canUpload = cloud.data?.enabled && cloud.data.rclone_available && cloud.data.remotes.length > 0;

  const byFolder = new Map<string, FileRow[]>();
  for (const f of files) {
    const k = folderOf(f.dest_path);
    byFolder.set(k, [...(byFolder.get(k) ?? []), f]);
  }

  return (
    <div className="flex flex-col gap-6">
      <Link to="/projects" className="flex w-fit items-center gap-1 text-sm text-text-muted hover:text-cyan-glow">
        <ArrowLeft size={14} /> Projets
      </Link>

      <header className="flex flex-wrap items-center gap-3">
        <span
          className="inline-block h-4 w-4 rounded-full"
          style={{ backgroundColor: project?.color_hex ?? "#8B5CF6" }}
        />
        <h1 className="min-w-0 font-display text-2xl font-semibold [overflow-wrap:anywhere]">{project?.name ?? "Projet"}</h1>
        {project && <Badge tone="violet">{project.slug}</Badge>}

        {canUpload && id && (
          <div className="ml-auto flex items-center gap-2">
            <select
              value={remote}
              onChange={(e) => setRemote(e.target.value)}
              className="rounded-lg border border-border-default bg-bg-surface px-2 py-1 text-xs"
            >
              <option value="">Choisir un cloud...</option>
              {cloud.data?.remotes.map((r) => (
                <option key={r} value={r}>
                  {r.replace(":", "")}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={!remote || upload.isPending}
              onClick={() =>
                upload.mutate(
                  { project_id: id, remote },
                  { onSuccess: () => toast.info("Envoi lancé, suivi dans les Logs") },
                )
              }
            >
              {upload.isPending ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />}
              {upload.isSuccess ? "Envoi lancé" : "Cloud"}
            </Button>
          </div>
        )}
      </header>

      <div className="flex flex-wrap gap-3 text-sm text-text-secondary">
        <span>{plural(stats?.count ?? files.length, "fichier")}</span>
        <span>·</span>
        <span>{formatBytes(stats?.total_bytes)}</span>
        <span>·</span>
        <span>{plural(byFolder.size, "emplacement")}{hasNextPage ? " affichés" : ""}</span>
      </div>

      {isPending ? (
        <SkeletonGrid />
      ) : files.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Projet vide"
          hint="Aucun fichier pour l'instant. Importe des rushes depuis un support (menu Supports)."
        />
      ) : (
        [...byFolder.entries()].map(([folder, items]) => (
          <section key={folder} className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <HardDrive size={13} />
              <span className="truncate font-mono">{folder}</span>
              <span>· {items.length}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {items.map((f) => (
                <Card key={f.id} className="p-2">
                  <button onClick={() => setPreview(f)} className="w-full text-left">
                    <Thumb src={`/api/thumbnails/${f.id}`} name={f.original_name} kind={f.file_category} className="mb-1 h-24" />
                    <div className="truncate text-[11px] text-text-primary">{f.original_name}</div>
                  </button>
                  <div className="mt-1 flex items-center justify-between">
                    {f.is_compressed ? <Badge tone="cyan">H.265</Badge> : <span className="text-[10px] text-text-muted">{kindLabel(f.file_category)}</span>}
                    <button
                      title="Révéler dans le Finder"
                      aria-label={`Révéler ${f.original_name} dans le Finder`}
                      onClick={() => reveal.mutate(f.id)}
                      className="text-text-muted hover:text-cyan-glow"
                    >
                      <FolderOpen size={14} />
                    </button>
                  </div>
                </Card>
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
