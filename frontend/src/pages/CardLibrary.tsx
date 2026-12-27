import { ArrowLeft, ArrowUpFromLine, Check, FolderInput, HardDriveDownload, Images, Link2, Loader2, Play, Rows3, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { Thumb } from "@/components/library/Thumb";
import { FilesView } from "@/components/cards/FilesView";
import { DiskChoice } from "@/components/cards/DiskChoice";
import { ImportResult } from "@/components/cards/ImportResult";
import { ImportSteps } from "@/components/cards/ImportSteps";
import { Lightbox } from "@/components/library/Lightbox";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { PageHead } from "@/components/ui/PageHead";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useCardGallery, useCards, useCardSummary, useEjectCard, useUpsertMapping } from "@/hooks/queries/useCards";
import { useCancelIngest, useCardSuggestion, useDestinations, useImportRuns, useStartIngest } from "@/hooks/queries/useIngest";
import { useProjects } from "@/hooks/queries/useProjects";
import type { BrowseEntry, GalleryEntry } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";
import { importSteps } from "@/lib/journey";
import { toast } from "@/lib/toast";

const CATEGORIES = [
  { key: "", label: "Tous" },
  { key: "photo", label: "Photos" },
  { key: "video", label: "Vidéos" },
  { key: "raw", label: "RAW" },
  { key: "audio", label: "Audio" },
];

const inCategory = (e: GalleryEntry, category: string) =>
  !category || e.kind === category || (category === "photo" && e.kind === "raw");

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
  const [backupPath, setBackupPath] = useState<string | null>(null);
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
      return inCategory(e, category) && (!q || e.name.toLowerCase().includes(q));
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

  const backupOptions = targets.filter((d) => d.writable && d.path !== destPath);
  // An unplugged backup disk must block the import, not silently turn into "no second copy".
  const backupLost = backupPath !== null && !backupOptions.some((d) => d.path === backupPath);

  const hasSelection = wholeCard || selected.size > 0;
  const { data: summary } = useCardSummary(uuid);
  // Folders have no known size before the scan: the total is then a minimum, and announced as such.
  const selectedBytes = useMemo(
    () => (wholeCard ? (summary?.total_bytes ?? 0) : allMedia.reduce((n, e) => (selected.has(e.rel_path) ? n + e.size_bytes : n), 0)),
    [wholeCard, summary, allMedia, selected],
  );
  const steps = importSteps(run, { chosen: hasSelection, ready: hasSelection && !!projectId && !!destPath });
  const launch = () => {
    if (!projectId || !destPath || !hasSelection || backupLost) return;
    start.mutate(
      {
        volume_uuid: uuid,
        project_id: projectId,
        destination_root: destPath,
        backup_root: backupPath,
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

  const viewToggle = (
    <div className="flex items-center gap-1 rounded-[10px] border border-border-subtle bg-bg-surface p-0.5">
      {([["gallery", "Galerie", Images], ["files", "Fichiers", Rows3]] as const).map(([key, label, Icon]) => (
        <button
          key={key}
          onClick={() => setView(key)}
          aria-pressed={view === key}
          className={`flex items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-sm ${view === key ? "bg-accent/8 text-accent" : "text-text-secondary hover:text-text-primary"}`}
        >
          <Icon size={15} /> {label}
        </button>
      ))}
    </div>
  );

  return (
    <div className={`flex flex-col gap-4 ${hasSelection || importing ? "pb-96" : "pb-8"}`}>
      <Link to="/cards" className="flex w-fit items-center gap-1 text-sm text-text-muted hover:text-accent">
        <ArrowLeft size={14} /> Supports
      </Link>

      <PageHead
        title={
          <span className="flex flex-wrap items-center gap-2">
            {card?.volume_name ?? "Support"}
            {linkedProject && (
              <Badge tone="accent"><Link2 size={12} /> {linkedProject.name}</Badge>
            )}
          </span>
        }
        action={
          <>
            <Button variant={hasSelection || run ? "secondary" : "primary"} disabled={!card || importing} onClick={() => setWholeCard(true)}>
              <HardDriveDownload size={15} /> Tout le support
            </Button>
            <Button variant="secondary" disabled={eject.isPending || importing} onClick={() => eject.mutate(uuid, { onSuccess: () => toast.success("Support éjecté") })}>
              <ArrowUpFromLine size={15} /> Éjecter
            </Button>
          </>
        }
      >
        {summary ? `${plural(summary.total_files, "fichier")} · ${formatBytes(summary.total_bytes)}. ` : ""}
        Prends tout, ou choisis dans la galerie.
      </PageHead>

      <Card>
        <ImportSteps steps={steps} />
      </Card>

      {run && !running && run.id !== dismissedRun && (
        <ImportResult key={run.id} run={run} onDismiss={() => setDismissedRun(run.id)} />
      )}

      {view === "gallery" ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {viewToggle}
            {CATEGORIES.map((c) => {
              const n = c.key ? allMedia.filter((e) => inCategory(e, c.key)).length : allMedia.length;
              return n > 0 || !c.key ? (
                <Chip key={c.key} on={category === c.key} onClick={() => setCategory(c.key)}>
                  {c.label} <span className="font-mono text-text-secondary">{n}</span>
                </Chip>
              ) : null;
            })}
            <label className="relative min-w-40 flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <Input placeholder="Rechercher par nom" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </label>
            {filteredMedia.length > 0 && (
              <Button variant="ghost" onClick={selectAllGallery}>
                <Check size={15} /> Tout sélectionner ({filteredMedia.length})
              </Button>
            )}
          </div>
          {gallery.data?.truncated && (
            <Card className="border-warning/40 text-sm text-warning">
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
                    className={`group relative overflow-hidden rounded-[14px] border bg-bg-surface p-2 ${sel ? "border-accent" : "border-border-subtle"}`}
                  >
                    <button
                      onClick={(ev) => onGalleryToggle(idx, ev.shiftKey)}
                      className="absolute left-3 top-3 z-10 rounded bg-bg-void/70 p-0.5"
                      aria-pressed={sel}
                      aria-label={sel ? `Désélectionner ${e.name}` : `Sélectionner ${e.name}`}
                      title="Sélectionner (Maj+clic pour une plage)"
                    >
                      <Check size={13} className={sel ? "text-accent" : "text-text-muted"} />
                    </button>
                    <button onClick={() => showAt(idx)} className="w-full text-left">
                      <div className="relative">
                        <Thumb src={thumb(e.rel_path)} name={e.name} kind={e.kind} />
                        {(e.kind === "video" || e.kind === "audio") && (
                          <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                            <Play size={24} className="text-text-primary drop-shadow" />
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate text-xs text-text-primary">{e.name}</div>
                      <div className="flex justify-between text-xs text-text-muted">
                        <span>{kindLabel(e.kind)}</span>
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
        <>
        <div className="flex">{viewToggle}</div>
        <FilesView
          volumeUuid={uuid}
          path={path}
          setPath={setPath}
          selected={selected}
          onToggle={onFilesToggle}
          onPreview={(e: BrowseEntry) => setPreview({ src: viewSrc(e), name: e.name, kind: e.kind })}
        />
        </>
      )}

      {/* Sticky import bar: every import (bulk or manual) flows through this selection. */}
      {(hasSelection || importing) && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border-default bg-bg-elevated px-4 py-3 shadow-[var(--shadow-float)] sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-col gap-3">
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
                      className="rounded-md border border-border-subtle px-2 py-0.5 text-text-muted hover:border-danger/50 hover:text-danger disabled:opacity-50"
                    >
                      {cancelRun.isPending || cancelRun.isSuccess ? "Arrêt..." : "Annuler"}
                    </button>
                  </div>
                </div>
                <ProgressBar label="Import" value={progress?.bytes_done ?? 0} total={progress?.bytes_total ?? 0} />
                {progress?.filename && (
                  <div className="truncate text-xs text-text-muted">{progress.filename}</div>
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
                </strong>
                {selectedBytes > 0 && ` · ${selectedDirs.size > 0 && !wholeCard ? "au moins " : ""}${formatBytes(selectedBytes)}`}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {(!projectId || !destPath) && (
                  <span className="text-xs text-text-muted">
                    {!projectId ? "Choisis un projet" : "Choisis une destination"}
                  </span>
                )}
                <Button variant="ghost" onClick={clearSelection}>Vider</Button>
                <Button onClick={launch} disabled={!projectId || !destPath || backupLost}>
                  <FolderInput size={14} /> Importer
                </Button>
              </div>
            </div>
            )}

            {!importing && (
            <div className="grid max-h-[46vh] gap-4 overflow-y-auto md:grid-cols-2 lg:grid-cols-3">
                <div className="flex min-w-0 flex-col gap-2">
                  <span className="text-sm font-semibold">Projet</span>
                  {candidate && candidate.project_id !== projectId && (
                    <button
                      onClick={() => setChosenProject(candidate.project_id)}
                      className="flex items-center gap-2 rounded-[10px] border border-accent/40 bg-accent/10 px-3 py-2 text-left text-xs text-accent"
                    >
                      <Sparkles size={13} className="shrink-0" />
                      <span className="min-w-0 truncate">Projet suggéré : {candidate.project_name}</span>
                    </button>
                  )}
                  <ProjectPicker selectedId={projectId} onSelect={setChosenProject} />
                </div>
                <DiskChoice
                  title="Destination"
                  disks={targets}
                  value={destPath}
                  adding={selectedBytes}
                  onChange={(path) => {
                    setDestPath(path);
                    setDestTouched(true);
                    if (path === backupPath) setBackupPath(null);
                  }}
                >
                  {!linkedProject && (
                    <label className="flex items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        className="accent-accent"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                      />
                      Lier ce support à ce projet (détection auto aux prochains branchements)
                    </label>
                  )}
                </DiskChoice>
                <DiskChoice
                  title="Deuxième copie"
                  none="Aucune : un seul exemplaire"
                  disks={backupOptions}
                  value={backupPath}
                  adding={selectedBytes}
                  onChange={setBackupPath}
                >
                  <p className={`text-xs ${backupLost ? "text-warning" : "text-text-secondary"}`}>
                    {backupLost
                      ? "Le disque choisi n'est plus disponible : rebranche-le ou choisis autre chose."
                      : backupOptions.length === 0
                        ? "Branche un autre disque pour protéger tes rushes."
                        : "Conseillé : faite toute seule après l'import, puis vérifiée."}
                  </p>
                </DiskChoice>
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
