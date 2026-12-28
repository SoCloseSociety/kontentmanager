import { ChevronDown, Eye, FolderInput, HardDrive, Images, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { DayHeading } from "@/components/library/DayHeading";
import { MediaPreview } from "@/components/library/MediaPreview";
import { MediaTile, tileGrid } from "@/components/library/MediaTile";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Button, buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Showcase } from "@/components/ui/Showcase";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useLibraryFiles, useLibraryStats, useProjectStats, useReassignFiles } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { useDebounced } from "@/hooks/useDebounced";
import { cn } from "@/lib/cn";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, formatDuration, kindLabel, plural } from "@/lib/format";
import { dayKey, dayLabel } from "@/lib/media-groups";
import { toast } from "@/lib/toast";

type Group = { key: string; label: string; items: FileRow[]; bytes: number; start: number };

/** One shooting day of one camera: the unit that usually lands in the wrong project as a whole. */
function groupByShoot(files: FileRow[]): Group[] {
  const by = new Map<string, Omit<Group, "start">>();
  for (const f of files) {
    const day = f.capture_date?.slice(0, 10) ?? dayKey(new Date(`${f.ingested_at}Z`));
    const camera = f.camera_model ?? f.camera_make ?? "Appareil inconnu";
    const key = `${day}|${camera}`;
    let group = by.get(key);
    if (!group) by.set(key, (group = { key, label: `${dayLabel(day)} · ${camera}`, items: [], bytes: 0 }));
    group.items.push(f);
    group.bytes += f.size_bytes;
  }
  let start = 0;
  return [...by.values()].map((g) => {
    const placed = { ...g, start };
    start += g.items.length;
    return placed;
  });
}

export function ManualTriage() {
  const { data: projects = [] } = useProjects(true);
  const { data: projectStats = [] } = useProjectStats();
  const { data: whole } = useLibraryStats();
  const [sourceProjectId, setSourceProjectId] = useState("");
  const [targetProjectId, setTargetProjectId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [preview, setPreview] = useState<FileRow | null>(null);
  const shift = useRef(false);

  const needle = useDebounced(search.trim());
  const { files, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId: sourceProjectId, search: needle, sort: "capture" });
  const reassign = useReassignFiles();

  const groups = useMemo(() => groupByShoot(files), [files]);
  const shown = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  // Only what is on screen can be moved: a file hidden by a new filter must never follow silently.
  const chosen = shown.filter((f) => selected.has(f.id));
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const target = targetProjectId ? names.get(targetProjectId) : undefined;
  const moving = chosen.filter((f) => f.project_id !== targetProjectId);
  const already = chosen.length - moving.length;
  const empty = whole?.count === 0;

  const clear = () => {
    setSelected(new Set());
    setAnchor(null);
    setChoosing(false);
  };

  useEffect(() => {
    if (preview) return;
    const onKey = (e: KeyboardEvent) => {
      const on = e.target as HTMLElement | null;
      if (on && (on.tagName === "INPUT" || on.tagName === "TEXTAREA" || on.tagName === "SELECT" || on.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "a") {
        setSelected(new Set(files.map((f) => f.id)));
      } else if (e.key === "i") {
        setSelected((prev) => new Set(files.filter((f) => !prev.has(f.id)).map((f) => f.id)));
      } else if (e.key === "Escape") {
        setSelected(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [files, preview]);

  const toggle = (index: number, range: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (range && anchor !== null) {
        for (const f of shown.slice(Math.min(anchor, index), Math.max(anchor, index) + 1)) next.add(f.id);
      } else {
        const { id } = shown[index];
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    setAnchor(index);
  };

  const toggleGroup = (items: FileRow[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = items.every((f) => next.has(f.id));
      for (const f of items) (allIn ? next.delete(f.id) : next.add(f.id));
      return next;
    });
  };

  const doAssign = () => {
    if (!targetProjectId || moving.length === 0) return;
    reassign.mutate(
      { file_ids: moving.map((f) => f.id), project_id: targetProjectId },
      {
        onSuccess: (r) => {
          clear();
          if (r.failed > 0) toast.error(`${plural(r.failed, "fichier")} non déplacé${r.failed > 1 ? "s" : ""} : absent du disque ou disque débranché`);
          else toast.success(`${plural(r.moved, "fichier")} déplacé${r.moved > 1 ? "s" : ""}, annexes comprises`);
        },
      },
    );
  };

  const sources = [
    { id: "", name: "Tous les fichiers", files: whole?.count ?? 0, bytes: whole?.total_bytes ?? 0 },
    ...projectStats
      .filter((s) => s.files > 0)
      // Files outlive a deleted project: this page is where they can be given a new home.
      .map((s) => ({ id: s.project_id, name: names.get(s.project_id) ?? "Projet supprimé", files: s.files, bytes: s.bytes }))
      .sort((a, b) => b.files - a.files),
  ];

  return (
    <div className={`flex flex-col gap-6 ${chosen.length > 0 ? "pb-40" : ""}`}>
      <Showcase
        art={<TwoFolders moving={chosen.length > 0} />}
        title="Tri"
        actions={
          empty ? (
            <Link to="/cards" className={buttonClass("primary")}>
              <HardDrive size={15} /> Voir les supports
            </Link>
          ) : (
            <>
              <Button variant="secondary" disabled={files.length === 0} onClick={() => setSelected(new Set(files.map((f) => f.id)))}>
                Tout prendre <Key>A</Key>
              </Button>
              <Button
                variant="secondary"
                disabled={files.length === 0}
                onClick={() => setSelected(new Set(files.filter((f) => !selected.has(f.id)).map((f) => f.id)))}
              >
                Inverser <Key>I</Key>
              </Button>
            </>
          )
        }
        aside={
          empty || !whole ? undefined : (
            <>
              <h2 className="font-semibold">D'où viennent les fichiers à déplacer</h2>
              <ul className="-m-1 flex max-h-56 flex-col gap-2 overflow-y-auto p-1" aria-label="Fichiers à trier">
                {sources.map((s) => {
                  const on = s.id === sourceProjectId;
                  return (
                    <li key={s.id}>
                      <button
                        aria-pressed={on}
                        onClick={() => {
                          setSourceProjectId(s.id);
                          clear();
                        }}
                        className={cn(
                          "flex w-full flex-wrap items-center gap-x-3 rounded-[10px] border px-3 py-2 text-left text-sm transition-colors",
                          on ? "border-accent bg-accent/8" : "border-border-subtle bg-bg-surface hover:border-accent",
                        )}
                      >
                        <span className="min-w-0 flex-1 basis-32 truncate font-semibold">{s.name}</span>
                        <span className="text-xs text-text-secondary">
                          {plural(s.files, "fichier")} · {formatBytes(s.bytes)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )
        }
      >
        {empty ? "Rien à trier avant ton premier import." : "Des fichiers dans le mauvais projet ? Clique dessus, choisis le bon projet, déplace."}
      </Showcase>

      {!empty && (
        <label className="relative block">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input
            placeholder="Nom ou caméra"
            aria-label="Rechercher"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              clear();
            }}
            className="pl-9"
          />
        </label>
      )}

      {isPending ? (
        <SkeletonGrid />
      ) : files.length === 0 ? (
        !empty && (
          <EmptyState
            icon={Images}
            title="Rien ne correspond"
            hint="Essaie un autre mot ou un autre projet."
            action={
              <Button variant="secondary" onClick={() => { setSearch(""); setSourceProjectId(""); }}>
                Voir tous les fichiers
              </Button>
            }
          />
        )
      ) : (
        <div className="flex flex-col gap-6" onClickCapture={(e) => { shift.current = e.shiftKey; }}>
          {groups.map((g, i) => (
            <section key={g.key} className="flex flex-col gap-2">
              <DayHeading
                label={g.label}
                count={g.items.length}
                bytes={g.bytes}
                partial={hasNextPage && i === groups.length - 1}
                action={
                  <Button variant="ghost" onClick={() => toggleGroup(g.items)}>
                    {g.items.every((f) => selected.has(f.id)) ? "Retirer ce groupe" : "Prendre ce groupe"}
                  </Button>
                }
              />
              <div className={tileGrid}>
                {g.items.map((f, n) => (
                  <MediaTile
                    key={f.id}
                    src={`/api/thumbnails/${f.id}`}
                    name={f.original_name}
                    kind={f.file_category}
                    mark={f.duration_sec ? formatDuration(f.duration_sec) : null}
                    meta={`${kindLabel(f.file_category)} · ${formatBytes(f.size_bytes)}`}
                    extra={names.get(f.project_id) ?? "Projet supprimé"}
                    selected={selected.has(f.id)}
                    onToggle={(range) => toggle(g.start + n, range)}
                    onOpen={() => toggle(g.start + n, shift.current)}
                    action={
                      <button
                        title="Voir en grand"
                        aria-label={`Voir ${f.original_name} en grand`}
                        onClick={() => setPreview(f)}
                        className="absolute bottom-2 right-2 rounded-[10px] p-2 text-text-muted hover:bg-bg-hover hover:text-accent"
                      >
                        <Eye size={15} />
                      </button>
                    }
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
            Charger plus
          </Button>
        </div>
      )}

      {chosen.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border-default bg-bg-elevated py-3 shadow-[var(--shadow-float)]">
          <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 sm:px-6">
            {choosing && (
              <div className="max-h-[46vh] w-full overflow-y-auto sm:ml-auto sm:max-w-md">
                <ProjectPicker
                  selectedId={targetProjectId}
                  onSelect={(id) => {
                    setTargetProjectId(id);
                    setChoosing(false);
                  }}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 basis-52 text-sm" role="status">
                <strong>{plural(chosen.length, "fichier")}</strong> · {formatBytes(chosen.reduce((n, f) => n + f.size_bytes, 0))}
                <span className="block text-xs text-text-secondary [overflow-wrap:anywhere]">
                  {!target
                    ? "Choisis où les déplacer."
                    : moving.length === 0
                      ? `Déjà dans ${target}, choisis un autre projet.`
                      : `Vers ${target}${already > 0 ? ` · ${already} y ${already > 1 ? "sont" : "est"} déjà` : ""}`}
                </span>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={clear}>Vider</Button>
                <Button variant={moving.length > 0 && target ? "secondary" : "primary"} aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
                  {target ? "Changer de projet" : "Choisir le projet"}
                  <ChevronDown size={14} className={`transition-transform ${choosing ? "" : "rotate-180"}`} />
                </Button>
                {target && moving.length > 0 && (
                  <Button disabled={reassign.isPending} onClick={doAssign}>
                    {reassign.isPending ? <Loader2 size={14} className="animate-spin" /> : <FolderInput size={14} />}
                    Déplacer
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {preview && <MediaPreview file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd className="hidden rounded-[6px] border border-border-default px-1.5 font-mono text-xs text-text-secondary lg:inline" aria-hidden>
      {children}
    </kbd>
  );
}

/** Two project folders and a picture on its way from one to the other. */
function TwoFolders({ moving }: { moving: boolean }) {
  return (
    <>
      <ellipse cx="70" cy="101" rx="56" ry="4" className="fill-black/50" />
      <path d="M10 46a5 5 0 0 1 5-5h13l6 7h21a5 5 0 0 1 5 5v37a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5Z" className="fill-bg-elevated stroke-text-muted" strokeWidth="2" />
      <rect x="19" y="62" width="32" height="4" rx="2" className="fill-bg-hover" />
      <rect x="19" y="72" width="20" height="4" rx="2" className="fill-bg-hover" />
      <path d="M80 46a5 5 0 0 1 5-5h13l6 7h21a5 5 0 0 1 5 5v37a5 5 0 0 1-5 5H85a5 5 0 0 1-5-5Z" className="fill-bg-elevated stroke-accent" strokeWidth="2" />
      <rect x="89" y="62" width="14" height="11" rx="2" className="fill-accent opacity-60" />
      <rect x="107" y="62" width="14" height="11" rx="2" className="fill-bg-hover" />
      <rect x="89" y="77" width="14" height="11" rx="2" className="fill-bg-hover" />
      <rect x="107" y="77" width="14" height="11" rx="2" className="fill-accent opacity-35" />
      <path d="M35 34C44 10 96 10 105 30" className={moving ? "stroke-accent" : "stroke-text-muted"} strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" />
      <path d="m98 28 8 5 3-9" className={moving ? "stroke-accent" : "stroke-text-muted"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <g className={moving ? "breathe" : undefined}>
        <rect x="56" y="5" width="28" height="22" rx="4" className="fill-bg-surface stroke-accent" strokeWidth="2" />
        <path d="m60 23 7-8 5 5 3-3 5 6Z" className="fill-accent" />
      </g>
    </>
  );
}
