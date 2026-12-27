import { ArrowLeft, ArrowUpFromLine, Check, FolderInput, HardDriveDownload, Images, Link2, Loader2, Play, Rows3, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Thumb } from "@/components/library/Thumb";
import { FilesView } from "@/components/cards/FilesView";
import { ImportResult } from "@/components/cards/ImportResult";
import { Lightbox } from "@/components/library/Lightbox";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useCardGallery, useCards, useEjectCard, useUpsertMapping } from "@/hooks/queries/useCards";
import { useCancelIngest, useCardSuggestion, useDestinations, useImportRuns, useStartIngest } from "@/hooks/queries/useIngest";
import { useProjects } from "@/hooks/queries/useProjects";
import type { BrowseEntry, GalleryEntry } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";
import { toast } from "@/lib/toast";

const CATEGORIES = [
  { key: "", label: "Tous" },
  { key: "photo", label: "Photos" },
  { key: "video", label: "Vidéos" },
  { key: "raw", label: "RAW" },
  { key: "audio", label: "Audio" },
];

type PreviewItem = { src: string; name: string; kind: string; index?: number };

export function CardLibrary() {
  const { uuid = "" } = useParams<{ uuid: string }>();
  // Keyed by card: a selection made on one card must never survive a jump to another.
  return <CardHub key={uuid} uuid={uuid} />;
}

function CardHub({ uuid }: { uuid: string }) {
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
  // The whole card, without listing its files: the only way to cover cards beyond the gallery limit.
  const [wholeCard, setWholeCard] = useState(false);
  const [preview, setPreview] = useState<PreviewItem | null>(null);
  // Render the grid in pages so a 2000-media card stays smooth to scroll.
  const PAGE = 120;
  const [visible, setVisible] = useState(PAGE);

  const [chosenProject, setChosenProject] = useState<string | null>(null);
  const [destPath, setDestPath] = useState<string | null>(null);
  const [dismissedRun, setDismissedRun] = useState<string | null>(null);

  // A linked card imports into its project without asking; an unknown one gets a scored suggestion.
  const suggestion = useCardSuggestion(uuid, !!card && !card.mapped_project_id);
  const detected = suggestion.data?.detection;
  const candidate = detected && detected.score >= 50 ? detected.candidates[0] : undefined;
  const projectId = chosenProject ?? card?.mapped_project_id ?? detected?.project_id ?? null;

  const gallery = useCardGallery(uuid, "", view === "gallery");
  const destinations = useDestinations(projectId);
  const start = useStartIngest();
  const cancelRun = useCancelIngest();
  const { data: runs = [] } = useImportRuns();
  const run = runs.find((x) => x.volume_uuid === uuid);
  const running = run?.status === "running";
  const importing = start.isPending || running;
  const progress = running ? run.progress : null;
  const [destTouched, setDestTouched] = useState(false);
  // Anchor index for shift-click range selection in the gallery.
  const [anchor, setAnchor] = useState<number | null>(null);
  // Reset paging AND the shift-select anchor when the filtered list changes: a stale anchor would
  // index past the shorter list and crash the range loop.
  useEffect(() => {
    setVisible(PAGE);
    setAnchor(null);
  }, [category, search, uuid]);

  // The card itself is not a destination: a copy next to the original protects nothing.
  const targets = useMemo(
    () => (destinations.data ?? []).filter((d) => d.volume_uuid !== uuid),
    [destinations.data, uuid],
  );

  // Auto-pick a destination only until the user chooses one, so the 5s destinations refetch never
  // overwrites a manual choice. Prefer the project's backup drive when connected.
  useEffect(() => {
    if (destTouched) return;
    const usable = targets.filter((d) => d.writable);
    const pick = usable.find((d) => d.is_backup_target) ?? usable.find((d) => d.kind === "internal") ?? usable[0];
    setDestPath(pick?.path ?? null);
  }, [targets, destTouched]);

  // React once to the end of the import started from this page (the global watcher announces it).
  const launched = useRef<{ id: string; projectId: string; remember: boolean } | null>(null);
  const { mutate: linkCard } = upsertMapping;
  useEffect(() => {
    const mine = launched.current;
    if (!mine || run?.id !== mine.id || run.status === "running") return;
    launched.current = null;
    // Keep the selection unless everything landed, so a retry does not need re-picking (files that
    // succeeded are skipped as duplicates).
    if (!summarizeRun(run).clean) return;
    setSelected(new Set());
    setSelectedDirs(new Set());
    setWholeCard(false);
    setAnchor(null);
    if (mine.remember) linkCard({ volume_uuid: uuid, project_id: mine.projectId });
  }, [run, uuid, linkCard]);

  const allMedia = useMemo(() => gallery.data?.entries ?? [], [gallery.data]);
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
    setWholeCard(false);
    setSelected(new Set());
    setSelectedDirs(new Set());
    setAnchor(null);
  };

  const thumb = (rel: string) => `/api/cards/${uuid}/thumb?path=${encodeURIComponent(rel)}`;
  const mediaUrl = (rel: string) => `/api/cards/${uuid}/media?path=${encodeURIComponent(rel)}`;
  const viewSrc = (e: { rel_path: string; kind: string }) => (e.kind === "raw" ? thumb(e.rel_path) : mediaUrl(e.rel_path));

  const hasSelection = wholeCard || selected.size > 0;
  const launch = () => {
    if (!projectId || !destPath || !hasSelection) return;
    start.mutate(
      {
        volume_uuid: uuid,
        project_id: projectId,
        destination_root: destPath,
        include_other: true,
        subpaths: wholeCard ? undefined : [...selected],
      },
      { onSuccess: (r) => (launched.current = { id: r.id, projectId, remember: remember && !linkedProject }) },
    );
  };
  const showAt = (index: number) => {
    const e = filteredMedia[index];
    if (e) setPreview({ src: viewSrc(e), name: e.name, kind: e.kind, index });
  };
  const percent = progress?.bytes_total ? Math.min(100, (progress.bytes_done / progress.bytes_total) * 100) : 0;

  return (
    <div className={`flex flex-col gap-4 ${hasSelection || importing ? "pb-96" : "pb-8"}`}>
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
            <Button variant="ghost" disabled={eject.isPending} onClick={() => eject.mutate(uuid, { onSuccess: () => toast.success("Support éjecté") })}>
              <ArrowUpFromLine size={14} /> Éjecter
            </Button>
            <Button variant="secondary" disabled={!card || importing} onClick={() => setWholeCard(true)}>
              <HardDriveDownload size={14} /> Tout le support
            </Button>
          </div>
          <p className="text-sm text-text-secondary">
            Parcours, visionne, puis sélectionne ce que tu veux importer : fichiers, dossiers ou tout le support.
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

      {run && !running && run.id !== dismissedRun && (
        <ImportResult key={run.id} run={run} onDismiss={() => setDismissedRun(run.id)} />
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
                <Sparkles size={14} /> Tout sélectionner ({filteredMedia.length})
              </Button>
            )}
          </div>
          {gallery.data?.truncated && (
            <Card className="border-amber-500/30 bg-amber-500/5 text-xs text-amber-200/90">
              Galerie limitée aux 2000 premiers médias : "Tout sélectionner" ne couvre que ce qui est
              affiché. Pour tout importer, utilise "Tout le support".
            </Card>
          )}

          {gallery.isPending ? (
            <Card className="flex items-center gap-2 text-sm text-text-muted">
              <Loader2 size={16} className="animate-spin" /> Analyse des médias du support...
            </Card>
          ) : gallery.isError ? (
            <Card className="text-sm text-warning">{gallery.error.message}</Card>
          ) : filteredMedia.length === 0 ? (
            <Card className="text-sm text-text-muted">Aucun média pour ce filtre.</Card>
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
                      aria-label={sel ? `Désélectionner ${e.name}` : `Sélectionner ${e.name}`}
                      title="Sélectionner (Maj+clic pour une plage)"
                    >
                      <Check size={13} className={sel ? "text-cyan-glow" : "text-text-muted"} />
                    </button>
                    <button onClick={() => showAt(idx)} className="w-full text-left">
                      <div className="relative">
                        <Thumb src={thumb(e.rel_path)} name={e.name} kind={e.kind} />
                        {(e.kind === "video" || e.kind === "audio") && (
                          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                            <Play size={24} className="text-white drop-shadow" />
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate text-xs text-text-primary">{e.name}</div>
                      <div className="flex justify-between text-[10px] text-text-muted">
                        <span className="font-mono">{kindLabel(e.kind)}</span>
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
      {(hasSelection || importing) && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-bg-elevated/95 py-3 pl-20 pr-6 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl flex-col gap-3">
            {importing && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-3 text-xs text-text-secondary">
                  <span>Import en cours...</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono">
                      {progress?.total
                        ? `${progress.done}/${progress.total} · ${formatBytes(progress.bytes_done)} / ${formatBytes(progress.bytes_total)}`
                        : "analyse du support..."}
                    </span>
                    <button
                      onClick={() => cancelRun.mutate(uuid)}
                      disabled={cancelRun.isPending || cancelRun.isSuccess || !running}
                      className="rounded-md border border-border-subtle px-2 py-0.5 text-text-muted hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                    >
                      {cancelRun.isPending || cancelRun.isSuccess ? "Arrêt..." : "Annuler"}
                    </button>
                  </div>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-border-subtle">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-glow to-cyan-glow transition-[width] duration-300"
                    style={{ width: `${Math.max(2, percent)}%` }}
                  />
                </div>
                {progress?.filename && (
                  <div className="truncate text-[10px] text-text-muted">{progress.filename}</div>
                )}
              </div>
            )}
            {!importing && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm">
                <strong>
                  {wholeCard
                    ? "Tout le support"
                    : [
                        selected.size > selectedDirs.size && plural(selected.size - selectedDirs.size, "fichier"),
                        selectedDirs.size > 0 && `${plural(selectedDirs.size, "dossier")} (contenu entier)`,
                      ]
                        .filter(Boolean)
                        .join(" + ")}
                </strong>{" "}
                à importer
              </span>
              <div className="flex items-center gap-2">
                {(!projectId || !destPath) && (
                  <span className="text-xs text-text-muted">
                    {!projectId ? "Choisis un projet ->" : "Choisis une destination ->"}
                  </span>
                )}
                <Button variant="ghost" onClick={clearSelection}>Vider</Button>
                <Button onClick={launch} disabled={!projectId || !destPath}>
                  <FolderInput size={14} /> Importer
                </Button>
              </div>
            </div>
            )}

            {!importing && (
            <div className="grid max-h-[42vh] gap-3 overflow-y-auto md:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-2">
                  {candidate && candidate.project_id !== projectId && (
                    <button
                      onClick={() => setChosenProject(candidate.project_id)}
                      className="flex items-center gap-2 rounded-lg border border-violet-core/40 bg-violet-core/10 px-3 py-2 text-left text-xs text-violet-glow"
                    >
                      <Sparkles size={13} className="shrink-0" />
                      <span className="min-w-0 truncate">Projet suggéré : {candidate.project_name}</span>
                    </button>
                  )}
                  <ProjectPicker selectedId={projectId} onSelect={setChosenProject} />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-text-secondary">Destination</span>
                  {targets.map((d) => (
                    <button
                      key={d.path}
                      disabled={!d.writable}
                      onClick={() => {
                        setDestPath(d.path);
                        setDestTouched(true);
                      }}
                      className={`flex items-center justify-between gap-2 rounded-lg border p-2 text-left text-sm disabled:cursor-not-allowed disabled:opacity-40 ${d.path === destPath ? "border-cyan-glow bg-cyan-glow/10" : "border-border-subtle"}`}
                    >
                      <span className="min-w-0 truncate">{d.label}</span>
                      <span className="shrink-0 text-xs text-text-muted">
                        {!d.writable
                          ? "Lecture seule"
                          : `${d.is_backup_target ? "Sauvegarde du projet" : d.kind === "external" ? "Externe" : "Interne"} · ${formatBytes(d.free_bytes)} libres`}
                      </span>
                    </button>
                  ))}
                  <Badge tone="default" className="w-fit">Documents et fichiers non-média inclus</Badge>
                  {!linkedProject && (
                    <label className="flex items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        className="accent-cyan-core"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                      />
                      Lier ce support à ce projet (détection auto aux prochains branchements)
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {preview && (
        <Lightbox
          item={preview}
          onClose={() => setPreview(null)}
          onPrev={preview.index ? () => showAt(preview.index! - 1) : undefined}
          onNext={
            preview.index !== undefined && preview.index < filteredMedia.length - 1
              ? () => showAt(preview.index! + 1)
              : undefined
          }
        />
      )}
    </div>
  );
}
