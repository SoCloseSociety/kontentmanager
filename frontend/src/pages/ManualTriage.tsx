import { Check, FolderInput, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Thumb } from "@/components/library/Thumb";
import { MediaPreview } from "@/components/library/MediaPreview";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useLibraryFiles, useReassignFiles } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import type { FileRow } from "@/lib/api-types";
import { kindLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

function groupKey(f: FileRow): string {
  const date = f.capture_date?.slice(0, 10) ?? f.ingested_at.slice(0, 10);
  const cam = f.camera_model ?? f.camera_make ?? "Appareil inconnu";
  return `${date} · ${cam}`;
}

export function ManualTriage() {
  const { data: projects = [] } = useProjects(true);
  const [sourceProjectId, setSourceProjectId] = useState<string>("");
  const [targetProjectId, setTargetProjectId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<FileRow | null>(null);
  const [bigPreview, setBigPreview] = useState<FileRow | null>(null);

  const { files, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId: sourceProjectId });
  const reassign = useReassignFiles();

  const grouped = useMemo(() => {
    const by = new Map<string, FileRow[]>();
    for (const f of files) {
      const key = groupKey(f);
      by.set(key, [...(by.get(key) ?? []), f]);
    }
    return [...by.entries()];
  }, [files]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "a") {
        setSelected(new Set(files.map((f) => f.id)));
      } else if (e.key === "i") {
        setSelected((prev) => {
          const next = new Set<string>();
          for (const f of files) if (!prev.has(f.id)) next.add(f.id);
          return next;
        });
      } else if (e.key === "Escape") {
        setSelected(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [files]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectGroup = (items: FileRow[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = items.every((f) => next.has(f.id));
      for (const f of items) (allIn ? next.delete(f.id) : next.add(f.id));
      return next;
    });
  };

  const doAssign = () => {
    if (!targetProjectId || selected.size === 0) return;
    reassign.mutate(
      { file_ids: [...selected], project_id: targetProjectId },
      {
        onSuccess: (r) => {
          setSelected(new Set());
          if (r.failed > 0) toast.error(`${r.failed} fichier(s) non déplacés (absents du disque ou disque débranché)`);
          else toast.success(`${r.moved} fichier(s) déplacés, annexes comprises`);
        },
      },
    );
  };

  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-64px)]">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">Tri manuel</h1>
          <p className="text-sm text-text-secondary">
            Sélectionne des fichiers et déplace-les vers le bon projet. A = tout, I = inverser, Échap = vider.
          </p>
        </div>
        <select
          value={sourceProjectId}
          onChange={(e) => {
            setSourceProjectId(e.target.value);
            setSelected(new Set());
          }}
          className="min-w-0 max-w-full rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm"
        >
          <option value="">Tous les fichiers</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </header>

      <div className="grid flex-1 gap-4 lg:grid-cols-[220px_minmax(0,1fr)_220px] lg:overflow-hidden xl:grid-cols-[280px_minmax(0,1fr)_320px]">
        <div className="overflow-y-auto">
          <div className="mb-2 text-xs font-medium uppercase tracking-wider text-text-muted">
            Projet de destination
          </div>
          <ProjectPicker selectedId={targetProjectId} onSelect={setTargetProjectId} />
        </div>

        <div className="overflow-y-auto rounded-2xl border border-border-subtle bg-bg-elevated/40 p-3">
          {files.length === 0 ? (
            <div className="flex h-full items-center justify-center text-center text-sm text-text-muted">
              Aucun fichier importé. Importe des rushes depuis un support (menu Supports), puis reviens ici pour les retrier.
            </div>
          ) : (
            grouped.map(([key, items]) => (
              <div key={key} className="mb-4">
                <button
                  onClick={() => selectGroup(items)}
                  className="mb-2 flex items-center gap-2 font-display text-xs uppercase tracking-wider text-text-muted hover:text-cyan-glow"
                >
                  {key} · {items.length} fichier{items.length > 1 ? "s" : ""}
                </button>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-2">
                  {items.map((f) => (
                    <button
                      key={f.id}
                      onClick={() => {
                        toggle(f.id);
                        setPreview(f);
                      }}
                      className={`relative overflow-hidden rounded-lg border-2 text-left transition-all ${
                        selected.has(f.id)
                          ? "border-cyan-glow"
                          : "border-transparent hover:border-violet-core/40"
                      }`}
                    >
                      <Thumb src={`/api/thumbnails/${f.id}`} name={f.original_name} kind={f.file_category} className="h-20" />
                      {selected.has(f.id) && (
                        <span className="absolute right-1 top-1 rounded-full bg-cyan-glow p-0.5 text-bg-void">
                          <Check size={12} />
                        </span>
                      )}
                      <div className="truncate bg-bg-surface px-1 py-0.5 font-mono text-[9px] text-text-muted">
                        {f.original_name}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
          {hasNextPage && (
            <Button
              variant="secondary"
              className="w-full"
              disabled={isFetchingNextPage}
              onClick={() => fetchNextPage()}
            >
              Charger plus
            </Button>
          )}
        </div>

        <div className="overflow-y-auto rounded-2xl border border-border-subtle bg-bg-elevated/40 p-3">
          {preview ? (
            <div className="flex flex-col gap-3">
              <Thumb
                src={`/api/thumbnails/${preview.id}`}
                name={preview.original_name}
                kind={preview.file_category}
                className="h-44"
              />
              <div className="font-display text-sm font-semibold [overflow-wrap:anywhere]">{preview.original_name}</div>
              <div className="flex flex-wrap gap-2 text-xs text-text-muted">
                <Badge tone="cyan">{kindLabel(preview.file_category)}</Badge>
                {preview.camera_model && <span>{preview.camera_model}</span>}
                {preview.capture_date && <span>{preview.capture_date.slice(0, 10)}</span>}
              </div>
              <Button variant="secondary" onClick={() => setBigPreview(preview)}>
                Ouvrir en grand
              </Button>
            </div>
          ) : (
            <div className="text-sm text-text-muted">Sélectionne un fichier pour le prévisualiser.</div>
          )}
        </div>
      </div>

      <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-elevated/70 px-4 py-3 backdrop-blur-xl">
        <div className="text-sm text-text-secondary">
          {selected.size} fichier{selected.size > 1 ? "s" : ""} sélectionné{selected.size > 1 ? "s" : ""}
        </div>
        <Button disabled={selected.size === 0 || !targetProjectId || reassign.isPending} onClick={doAssign}>
          {reassign.isPending ? <Loader2 size={14} className="animate-spin" /> : <FolderInput size={14} />}
          Déplacer {selected.size} fichier{selected.size > 1 ? "s" : ""}
        </Button>
      </footer>

      {bigPreview && <MediaPreview file={bigPreview} onClose={() => setBigPreview(null)} />}
    </div>
  );
}
