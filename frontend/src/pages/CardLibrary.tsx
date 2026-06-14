import { ArrowLeft, ArrowUpFromLine, Check, FolderInput, Images, Link2, Loader2, Play, Rows3, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { FilesView } from "@/components/cards/FilesView";
import { Lightbox } from "@/components/library/Lightbox";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useCardGallery, useCards, useEjectCard, useUpsertMapping } from "@/hooks/queries/useCards";
import { useCancelIngest, useDestinations, useRunIngest } from "@/hooks/queries/useIngest";
import { useProjects } from "@/hooks/queries/useProjects";
import { useImportProgress } from "@/hooks/useImportProgress";
import type { BrowseEntry, GalleryEntry } from "@/lib/api-types";
import { toast } from "@/lib/toast";

const CATEGORIES = [
  { key: "", label: "Tous" },
  { key: "photo", label: "Photos" },
  { key: "video", label: "Videos" },
  { key: "raw", label: "RAW" },
  { key: "audio", label: "Audio" },
];

function formatBytes(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} To`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)} Mo`;
  return `${(n / 1e3).toFixed(0)} Ko`;
}

type PreviewItem = { src: string; name: string; kind: string };

export function CardLibrary() {
  const { uuid = "" } = useParams<{ uuid: string }>();
  const { data: cards = [] } = useCards();
  const { data: projects = [] } = useProjects(true);
  const card = cards.find((c) => c.volume_uuid === uuid);
  const linkedProject = card?.mapped_project_id
    ? projects.find((p) => p.id === card.mapped_project_id)
    : null;
  const eject = useEjectCard();
  const upsertMapping = useUpsertMapping();
  const [remember, setRemember] = useState(false);

  const [view, setView] = useState<"gallery" | "files">("gallery");
  const [path, setPath] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Track which selected entries are folders (only the Files view can select those) so the import bar
  // can be honest: a folder expands to many files on the backend.
  const [selectedDirs, setSelectedDirs] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<PreviewItem | null>(null);
  // Render the grid in pages so a 2000-media card stays smooth to scroll.
  const PAGE = 120;
  const [visible, setVisible] = useState(PAGE);

  const [projectId, setProjectId] = useState<string | null>(null);
  const [destPath, setDestPath] = useState<string | null>(null);
  const [result, setResult] = useState<{ persisted: number; failed: number; skipped_dupes: number } | null>(null);

  const gallery = useCardGallery(uuid, "", view === "gallery");
  const destinations = useDestinations(projectId);
  const run = useRunIngest();
  const cancelRun = useCancelIngest();
  const progress = useImportProgress(run.isPending);
  const [destTouched, setDestTouched] = useState(false);
  // Anchor index for shift-click range selection in the gallery.
  const [anchor, setAnchor] = useState<number | null>(null);
  // Reset paging AND the shift-select anchor when the filtered list changes: a stale anchor would
  // index past the shorter list and crash the range loop.
  useEffect(() => {
    setVisible(PAGE);
    setAnchor(null);
  }, [category, search, uuid]);

  // Auto-pick a destination only until the user chooses one, so the 5s destinations refetch never
  // overwrites a manual choice. Prefer the project's backup drive when connected.
  useEffect(() => {
    if (destTouched || !destinations.data || destinations.data.length === 0) return;
    const backup = destinations.data.find((d) => d.is_backup_target);
    setDestPath((backup ?? destinations.data.find((d) => d.kind === "internal") ?? destinations.data[0]).path);
  }, [destinations.data, destTouched]);

  const allMedia = gallery.data?.entries ?? [];
  const filteredMedia = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMedia.filter((e) => {
      const catOk = !category || e.kind === category || (category === "photo" && e.kind === "raw");
      return catOk && (!q || e.name.toLowerCase().includes(q));
    });
  }, [allMedia, category, search]);

  const toggle = (rel: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(rel) ? next.delete(rel) : next.add(rel);
      return next;
    });
  // Shift-click extends the selection from the last clicked tile to this one, so picking 200 of 2000
  // is one drag-range instead of 200 clicks.
  const onGalleryToggle = (index: number, shiftKey: boolean) => {
    if (shiftKey && anchor !== null) {
      const [lo, hi] = anchor < index ? [anchor, index] : [index, anchor];
      setSelected((prev) => {
        const next = new Set(prev);
        for (let i = lo; i <= hi; i++) {
          const item = filteredMedia[i];
          if (item) next.add(item.rel_path);
        }
        return next;
      });
      return;
    }
    toggle(filteredMedia[index].rel_path);
    setAnchor(index);
  };
  const selectAllGallery = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of filteredMedia) next.add(e.rel_path);
      return next;
    });
  // Files view toggle: mirror the dir-ness into selectedDirs so the count stays accurate.
  const onFilesToggle = (rel: string, isDir: boolean) => {
    toggle(rel);
    if (isDir) {
      setSelectedDirs((prev) => {
        const next = new Set(prev);
        next.has(rel) ? next.delete(rel) : next.add(rel);
        return next;
      });
    }
  };
  const clearSelection = () => {
    setSelected(new Set());
    setSelectedDirs(new Set());
    setAnchor(null);
  };

  const thumb = (rel: string) => `/api/cards/${uuid}/thumb?path=${encodeURIComponent(rel)}`;
  const mediaUrl = (rel: string) => `/api/cards/${uuid}/media?path=${encodeURIComponent(rel)}`;
  const viewSrc = (e: { rel_path: string; kind: string }) => (e.kind === "raw" ? thumb(e.rel_path) : mediaUrl(e.rel_path));

  const launch = () => {
    if (!projectId || selected.size === 0) return;
    run.mutate(
      { volume_uuid: uuid, project_id: projectId, destination_root: destPath, include_other: true, subpaths: [...selected] },
      {
        onSuccess: (r) => {
          setResult({ persisted: r.persisted, failed: r.failed, skipped_dupes: r.skipped_dupes });
          if (r.cancelled) {
            toast.error(`Import annule : ${r.persisted} importes avant l'arret. Selection conservee.`);
          } else if (r.failed > 0) {
            // Keep the selection so the user can retry the failures without re-picking everything
            // (re-importing the ones that succeeded is a no-op: they dedup away).
            toast.error(`${r.failed} echec(s), ${r.persisted} importes. Selection conservee pour reessayer.`);
          } else {
            clearSelection();
            const extra = r.skipped_dupes > 0 ? `, ${r.skipped_dupes} doublons ignores` : "";
            toast.success(`Import termine : ${r.persisted} fichiers${extra}`);
          }
          // Optionally remember this support for the project, so it is auto-detected next time.
          if (remember && projectId && !r.cancelled && r.failed === 0) {
            upsertMapping.mutate({ volume_uuid: uuid, project_id: projectId });
          }
        },
        onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Import echoue (voir les Logs)"),
      },
    );
  };

  return (
    <div className="flex flex-col gap-4 pb-28">
      <Link to="/cards" className="flex w-fit items-center gap-1 text-sm text-text-muted hover:text-cyan-glow">
        <ArrowLeft size={14} /> Supports
      </Link>

      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-semibold">{card?.volume_name ?? "Support"}</h1>
            {linkedProject && (
              <Badge tone="violet"><Link2 size={12} /> {linkedProject.name}</Badge>
            )}
            <Button variant="ghost" disabled={eject.isPending} onClick={() => eject.mutate(uuid)}>
              <ArrowUpFromLine size={14} /> Ejecter
            </Button>
          </div>
          <p className="text-sm text-text-secondary">
            Parcours, visionne et importe. {gallery.data?.truncated && "Galerie limitee aux 2000 premiers medias. "}
            Selectionne ce que tu veux importer (fichiers ou dossiers entiers).
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-border-subtle p-1">
          <button
            onClick={() => setView("gallery")}
            className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-sm ${view === "gallery" ? "bg-cyan-core/20 text-cyan-glow" : "text-text-muted"}`}
          >
            <Images size={15} /> Galerie
          </button>
          <button
            onClick={() => setView("files")}
            className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-sm ${view === "files" ? "bg-cyan-core/20 text-cyan-glow" : "text-text-muted"}`}
          >
            <Rows3 size={15} /> Fichiers
          </button>
        </div>
      </header>

      {result && (
        <Card className="flex items-center justify-between border-emerald-500/30 bg-emerald-500/5 text-sm">
          <span>
            Import termine : {result.persisted} copies, {result.skipped_dupes} doublons ignores
            {result.failed > 0 && `, ${result.failed} echecs`}.
          </span>
          <button onClick={() => setResult(null)} className="text-text-muted hover:text-text-primary">
            <X size={16} />
          </button>
        </Card>
      )}

      {view === "gallery" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm"
            >
              {CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
            <Input placeholder="Rechercher par nom..." value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-48 flex-1" />
            {filteredMedia.length > 0 && (
              <Button variant="ghost" onClick={selectAllGallery}>
                <Sparkles size={14} /> Tout selectionner ({filteredMedia.length})
              </Button>
            )}
          </div>
          {gallery.data?.truncated && (
            <Card className="border-amber-500/30 bg-amber-500/5 text-xs text-amber-200/90">
              Galerie limitee aux 2000 premiers medias : "Tout selectionner" ne couvre que ce qui est
              affiche. Pour tout importer, passe en vue Fichiers et selectionne le dossier racine.
            </Card>
          )}

          {gallery.isPending ? (
            <Card className="flex items-center gap-2 text-sm text-text-muted">
              <Loader2 size={16} className="animate-spin" /> Analyse des medias du support...
            </Card>
          ) : filteredMedia.length === 0 ? (
            <Card className="text-sm text-text-muted">Aucun media pour ce filtre.</Card>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {filteredMedia.slice(0, visible).map((e: GalleryEntry, idx: number) => {
                const sel = selected.has(e.rel_path);
                return (
                  <div
                    key={e.rel_path}
                    className={`group relative overflow-hidden rounded-2xl border bg-bg-surface p-2 ${sel ? "border-cyan-glow" : "border-border-subtle"}`}
                  >
                    <button
                      onClick={(ev) => onGalleryToggle(idx, ev.shiftKey)}
                      className="absolute left-3 top-3 z-10 rounded bg-bg-void/70 p-0.5"
                      aria-pressed={sel}
                      aria-label={sel ? `Deselectionner ${e.name}` : `Selectionner ${e.name}`}
                      title="Selectionner (Maj+clic pour une plage)"
                    >
                      <Check size={13} className={sel ? "text-cyan-glow" : "text-text-muted"} />
                    </button>
                    <button onClick={() => setPreview({ src: viewSrc(e), name: e.name, kind: e.kind })} className="w-full text-left">
                      <div className="relative">
                        <img
                          src={thumb(e.rel_path)}
                          alt={e.name}
                          loading="lazy"
                          className="h-32 w-full rounded-lg object-cover"
                          onError={(ev) => ((ev.currentTarget as HTMLImageElement).style.opacity = "0.15")}
                        />
                        {(e.kind === "video" || e.kind === "audio") && (
                          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                            <Play size={24} className="text-white drop-shadow" />
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate text-xs text-text-primary">{e.name}</div>
                      <div className="flex justify-between text-[10px] text-text-muted">
                        <span className="font-mono">{e.kind}</span>
                        <span>{formatBytes(e.size_bytes)}</span>
                      </div>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {filteredMedia.length > visible && (
            <div className="flex justify-center">
              <Button variant="secondary" onClick={() => setVisible((v) => v + PAGE)}>
                Charger plus ({filteredMedia.length - visible} restants)
              </Button>
            </div>
          )}
        </>
      ) : (
        <FilesView
          volumeUuid={uuid}
          path={path}
          setPath={setPath}
          selected={selected}
          onToggle={onFilesToggle}
          onPreview={(e: BrowseEntry) => setPreview({ src: viewSrc(e), name: e.name, kind: e.kind })}
        />
      )}

      {/* Sticky import bar: every import (bulk or manual) flows through this selection. */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-bg-elevated/95 px-6 py-3 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl flex-col gap-3">
            {run.isPending && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-3 text-xs text-text-secondary">
                  <span>Import en cours...</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">
                      {progress ? `${progress.done}/${progress.total}` : "preparation..."}
                    </span>
                    <button
                      onClick={() => cancelRun.mutate(uuid)}
                      disabled={cancelRun.isPending}
                      className="rounded-md border border-border-subtle px-2 py-0.5 text-text-muted hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                    >
                      {cancelRun.isPending ? "Arret..." : "Annuler"}
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-glow to-cyan-glow transition-[width] duration-300"
                    style={{ width: progress && progress.total ? `${(progress.done / progress.total) * 100}%` : "8%" }}
                  />
                </div>
                {progress?.filename && (
                  <div className="truncate text-[10px] text-text-muted">{progress.filename}</div>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">
                {(() => {
                  const dirs = selectedDirs.size;
                  const files = selected.size - dirs;
                  const parts: string[] = [];
                  if (files > 0) parts.push(`${files} fichier${files > 1 ? "s" : ""}`);
                  if (dirs > 0) parts.push(`${dirs} dossier${dirs > 1 ? "s" : ""} entier${dirs > 1 ? "s" : ""}`);
                  return (
                    <>
                      <strong>{parts.join(" + ")}</strong> a importer
                    </>
                  );
                })()}
              </span>
              <div className="flex items-center gap-2">
                {(!projectId || !destPath) && (
                  <span className="text-xs text-text-muted">
                    {!projectId ? "Choisis un projet ->" : "Choisis une destination ->"}
                  </span>
                )}
                <Button variant="ghost" onClick={clearSelection}>Vider</Button>
                <Button onClick={launch} disabled={!projectId || !destPath || run.isPending}>
                  {run.isPending ? <Loader2 size={14} className="animate-spin" /> : <FolderInput size={14} />}
                  Importer ({selected.size})
                </Button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
                <ProjectPicker selectedId={projectId} onSelect={setProjectId} />
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-text-secondary">Destination</span>
                  {destinations.data?.map((d) => (
                    <button
                      key={d.path}
                      onClick={() => {
                        setDestPath(d.path);
                        setDestTouched(true);
                      }}
                      className={`flex items-center justify-between rounded-lg border p-2 text-left text-sm ${d.path === destPath ? "border-cyan-glow bg-cyan-glow/10" : "border-border-subtle"}`}
                    >
                      <span className="truncate">{d.label}</span>
                      <span className="text-xs text-text-muted">
                        {d.is_backup_target ? "Sauvegarde du projet" : d.kind === "external" ? "Externe" : "Interne"}
                      </span>
                    </button>
                  ))}
                  <Badge tone="default" className="w-fit">Documents et fichiers non-media inclus</Badge>
                  {!linkedProject && (
                    <label className="flex items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        className="accent-cyan-core"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                      />
                      Lier ce support a ce projet (detection auto aux prochains branchements)
                    </label>
                  )}
                </div>
              </div>
          </div>
        </div>
      )}

      {preview && (
        <Lightbox item={preview} onClose={() => setPreview(null)} />
      )}
    </div>
  );
}
