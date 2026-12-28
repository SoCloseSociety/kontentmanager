import { ArrowLeft, ArrowUpFromLine, Check, FolderInput, HardDriveDownload, Images, Link2, Rows3, Search, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";

import { FilesView } from "@/components/cards/FilesView";
import { DiskChoice } from "@/components/cards/DiskChoice";
import { ImportResult } from "@/components/cards/ImportResult";
import { ImportSteps } from "@/components/cards/ImportSteps";
import { SavePath } from "@/components/cards/SavePath";
import { SdCard } from "@/components/home/OffloadScene";
import { DayHeading } from "@/components/library/DayHeading";
import { Lightbox } from "@/components/library/Lightbox";
import { MediaTile, tileGrid } from "@/components/library/MediaTile";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useCardGallery, useCards, useCardSummary, useEjectCard, useKnownFiles, useUpsertMapping } from "@/hooks/queries/useCards";
import { useCancelIngest, useCardSuggestion, useDestinations, useImportRuns, useStartIngest } from "@/hooks/queries/useIngest";
import { useClients } from "@/hooks/queries/useClients";
import { useProjects } from "@/hooks/queries/useProjects";
import type { BrowseEntry, GalleryEntry } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";
import { importSteps } from "@/lib/journey";
import { dayKey, groupByDay, mixLabel } from "@/lib/media-groups";
import { diskName, savePath, spaceWarning } from "@/lib/save-path";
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

const shotDay = (e: GalleryEntry) => dayKey(new Date(e.mtime * 1000));

type PreviewItem = { src: string; name: string; kind: string; index?: number };

export function CardLibrary() {
  const { uuid = "" } = useParams<{ uuid: string }>();
  // Keyed by card: a selection made on one card must never survive a jump to another.
  return <CardHub key={uuid} uuid={uuid} />;
}

function CardHub({ uuid }: { uuid: string }) {
  const { data: cards = [] } = useCards();
  const { data: projects = [] } = useProjects(true);
  const { data: clients = [] } = useClients();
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
  const [onlyNew, setOnlyNew] = useState(false);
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

  // Coming from a project page: that project is already the answer.
  const [params] = useSearchParams();
  const [chosenProject, setChosenProject] = useState<string | null>(params.get("project"));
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
  }, [category, search, onlyNew, uuid]);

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
    const pick = usable.find((d) => d.is_backup_target) ?? usable[0];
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

  // Latest day first, and each day in the order it was shot.
  const allMedia = useMemo(
    () =>
      (gallery.data?.entries ?? [])
        .map((e) => ({ e, day: shotDay(e) }))
        .sort((a, b) => b.day.localeCompare(a.day) || a.e.mtime - b.e.mtime || a.e.rel_path.localeCompare(b.e.rel_path))
        .map(({ e }) => e),
    [gallery.data],
  );
  const { data: known, isError: knownFailed } = useKnownFiles(uuid);
  const knownPaths = useMemo(() => new Set(known?.paths), [known]);
  const filteredMedia = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allMedia.filter((e) => {
      return inCategory(e, category) && !(onlyNew && knownPaths.has(e.rel_path)) && (!q || e.name.toLowerCase().includes(q));
    });
  }, [allMedia, category, search, onlyNew, knownPaths]);
  const days = useMemo(() => {
    let start = 0;
    return groupByDay(filteredMedia, shotDay).map((g) => {
      const day = { ...g, start };
      start += g.items.length;
      return day;
    });
  }, [filteredMedia]);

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
  const toggleDay = (items: GalleryEntry[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const e of items) on ? next.add(e.rel_path) : next.delete(e.rel_path);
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
  const chosen = useMemo(
    () => (hasSelection && !wholeCard ? allMedia.filter((e) => selected.has(e.rel_path)) : allMedia),
    [hasSelection, wholeCard, allMedia, selected],
  );
  // What was already imported is skipped by the copy, so it takes no room.
  const everything = wholeCard || !hasSelection;
  const alreadyChosen = everything ? [] : chosen.filter((e) => knownPaths.has(e.rel_path));
  const alreadyCount = everything ? (known?.paths.length ?? 0) : alreadyChosen.length;
  const alreadyBytes = everything ? (known?.bytes ?? 0) : alreadyChosen.reduce((n, e) => n + e.size_bytes, 0);
  const newBytes = Math.max(0, (hasSelection ? selectedBytes : (summary?.total_bytes ?? 0)) - alreadyBytes);
  const disk = targets.find((d) => d.path === destPath);
  const project = projects.find((p) => p.id === projectId);
  const parts = useMemo(
    () =>
      savePath({
        client: clients.find((c) => c.id === project?.client_id)?.name ?? null,
        project: project?.name ?? null,
        days: [...new Set(chosen.map(shotDay))],
      }),
    [clients, project, chosen],
  );
  const spaceProblem = spaceWarning(disk, newBytes, targets, !everything ? "Ta sélection" : "Tout le support");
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

      <section className="vitrine overflow-hidden rounded-[14px] border border-border-subtle">
        <div className="grid gap-x-10 gap-y-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              <svg viewBox="30 4 80 102" className="h-20 w-16 shrink-0 sm:h-24 sm:w-20" fill="none" aria-hidden>
                <SdCard state={card ? "on" : "off"} />
              </svg>
              <div className="min-w-0 flex-1 basis-40">
                <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{card?.volume_name ?? "Support"}</h1>
                {summary && (
                  <p className="text-sm text-text-secondary">
                    {plural(summary.total_files, "fichier")} · {formatBytes(summary.total_bytes)}
                    <span className="block">{mixLabel(summary.by_category)}</span>
                  </p>
                )}
                {linkedProject && (
                  <Badge tone="accent" className="mt-2"><Link2 size={12} /> <span className="min-w-0 truncate">{linkedProject.name}</span></Badge>
                )}
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-2">
              <Button variant={hasSelection || run ? "secondary" : "primary"} disabled={!card || importing} onClick={() => setWholeCard(true)}>
                <HardDriveDownload size={15} /> Tout importer
              </Button>
              <Button variant="secondary" disabled={!card || eject.isPending || importing} onClick={() => eject.mutate(uuid, { onSuccess: () => toast.success("Support éjecté") })}>
                <ArrowUpFromLine size={15} /> Éjecter
              </Button>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <div>
              <h2 className="font-semibold">Où iront tes fichiers</h2>
              <p className="text-sm text-text-secondary">
                {running
                  ? "Copie en cours, chaque fichier est vérifié."
                  : knownFailed
                    ? "Impossible de comparer ce support avec ta librairie."
                    : !known
                      ? "Je compare ce support avec ta librairie..."
                      : known.media > 0
                        ? `${known.media} sur ${plural(known.media_total, "média")} déjà dans ta librairie. Les autres n'y sont pas encore.`
                        : "Aucun n'est dans ta librairie. Rien n'est copié avant que tu cliques sur Importer."}
              </p>
            </div>
            {destinations.isPending ? (
              <div className="h-24 animate-pulse rounded-[10px] bg-bg-surface" />
            ) : (
              <SavePath disk={disk} parts={parts} adding={hasSelection ? newBytes : 0} warning={running ? null : spaceProblem} />
            )}
          </div>
        </div>
        <div className="border-t border-border-subtle bg-bg-deep/80 px-4 py-3 sm:px-6">
          <ImportSteps steps={steps} />
        </div>
      </section>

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
            {!!known?.media && (
              <Chip on={onlyNew} onClick={() => setOnlyNew(!onlyNew)}>
                Pas encore importés <span className="font-mono text-text-secondary">{allMedia.filter((e) => !knownPaths.has(e.rel_path)).length}</span>
              </Chip>
            )}
            <label className="relative min-w-40 flex-1 basis-52">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <Input placeholder="Rechercher par nom" aria-label="Rechercher par nom" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </label>
            {filteredMedia.length > 0 && !wholeCard && (
              <Button variant="ghost" onClick={selectAllGallery}>
                <Check size={15} /> Tout sélectionner ({filteredMedia.length})
              </Button>
            )}
          </div>
          {gallery.data?.truncated && (
            <Card className="border-warning/40 text-sm text-warning">
              Galerie limitée aux 2000 premiers médias : "Tout sélectionner" ne couvre que ce qui est
              affiché. Pour tout prendre, utilise "Tout importer".
            </Card>
          )}

          {gallery.isPending ? (
            <SkeletonGrid />
          ) : gallery.isError ? (
            <Card className="text-sm text-warning">{gallery.error.message}</Card>
          ) : filteredMedia.length === 0 ? (
            allMedia.length === 0 ? (
              <EmptyState icon={Images} title="Aucune photo ni vidéo" hint="Passe en vue Fichiers pour voir tout ce que contient ce support." />
            ) : (
              <EmptyState
                icon={Images}
                title={onlyNew && !search && !category && !gallery.data?.truncated ? "Tout est déjà importé" : "Rien ne correspond"}
                action={
                  <Button variant="secondary" onClick={() => { setCategory(""); setSearch(""); setOnlyNew(false); }}>
                    Effacer les filtres
                  </Button>
                }
              />
            )
          ) : (
            days
              .filter((g) => g.start < visible)
              .map((g) => {
                const all = g.items.every((e) => selected.has(e.rel_path));
                return (
                  <section key={g.key} className="flex flex-col gap-2">
                    <DayHeading
                      label={g.label}
                      count={g.items.length}
                      bytes={g.bytes}
                      action={
                        !wholeCard && <Button variant="ghost" onClick={() => toggleDay(g.items, !all)}>
                          <Check size={15} /> {all ? "Retirer ce jour" : "Prendre ce jour"}
                        </Button>
                      }
                    />
                    <div className={tileGrid}>
                      {g.items.slice(0, visible - g.start).map((e, i) => (
                        <MediaTile
                          key={e.rel_path}
                          src={thumb(e.rel_path)}
                          name={e.name}
                          kind={e.kind}
                          meta={`${kindLabel(e.kind)} · ${formatBytes(e.size_bytes)}`}
                          imported={knownPaths.has(e.rel_path)}
                          selected={wholeCard || selected.has(e.rel_path)}
                          onToggle={wholeCard ? undefined : (range) => onGalleryToggle(g.start + i, range)}
                          onOpen={() => showAt(g.start + i)}
                        />
                      ))}
                    </div>
                  </section>
                );
              })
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
          known={knownPaths}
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
              <div className="min-w-0 flex-1 basis-64 text-sm">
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
                {alreadyCount > 0 && <span className="text-text-secondary"> · {alreadyCount} déjà dans ta librairie, sautés</span>}
                {disk && (
                  <span className={`block text-xs [overflow-wrap:anywhere] ${spaceProblem ? "text-warning" : "text-text-secondary"}`}>
                    {spaceProblem ?? `Vers ${[diskName(disk), ...parts.map((p) => p.label)].join(" › ")}`}
                  </span>
                )}
              </div>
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
                  adding={newBytes}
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
                  adding={newBytes}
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
