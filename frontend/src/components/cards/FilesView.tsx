import {
  CheckCheck,
  ChevronRight,
  File,
  FileArchive,
  FileText,
  Film,
  Folder,
  Home,
  Image,
  Loader2,
  Music,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { useBrowseVolume } from "@/hooks/queries/useCards";
import type { BrowseEntry } from "@/lib/api-types";
import { formatBytes, kindLabel } from "@/lib/format";

function formatDate(mtime: number): string {
  const d = new Date(mtime * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function KindIcon({ kind }: { kind: string }) {
  const s = 16;
  switch (kind) {
    case "folder":
      return <Folder size={s} className="text-accent" />;
    case "video":
      return <Film size={s} className="text-accent" />;
    case "photo":
    case "raw":
      return <Image size={s} className="text-success" />;
    case "audio":
      return <Music size={s} className="text-warning" />;
    case "document":
      return <FileText size={s} className="text-info" />;
    case "archive":
      return <FileArchive size={s} className="text-warning" />;
    default:
      return <File size={s} className="text-text-muted" />;
  }
}

type Props = {
  volumeUuid: string;
  path: string;
  setPath: (p: string) => void;
  selected: Set<string>;
  /** Volume-relative paths the library already holds. */
  known: Set<string>;
  onToggle: (rel: string, isDir: boolean) => void;
  onPreview: (entry: BrowseEntry) => void;
};

/** Finder-style detailed file view: breadcrumb navigation through folders/subfolders, with columns
 *  (name, type, size, modified) and per-row selection for import. Built for deep trees. */
export function FilesView({ volumeUuid, path, setPath, selected, known, onToggle, onPreview }: Props) {
  const browse = useBrowseVolume(volumeUuid, path);
  const crumbs = useMemo(() => (path ? path.split("/") : []), [path]);
  const data = browse.data;
  // A flat DCIM dump can hold thousands of files; render in pages so the folder stays responsive.
  const PAGE = 300;
  const [visible, setVisible] = useState(PAGE);
  useEffect(() => setVisible(PAGE), [path, volumeUuid]);

  return (
    <div className="flex flex-col gap-2">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <button onClick={() => setPath("")} className="flex items-center gap-1 text-accent hover:underline">
          <Home size={14} /> Racine
        </button>
        {crumbs.map((c, i) => (
          <span key={crumbs.slice(0, i + 1).join("/")} className="flex items-center gap-1">
            <ChevronRight size={13} className="text-text-muted" />
            <button onClick={() => setPath(crumbs.slice(0, i + 1).join("/"))} className="hover:underline">
              {c}
            </button>
          </span>
        ))}
      </div>

      <div className="overflow-hidden rounded-[14px] border border-border-subtle bg-bg-deep">
        {/* Column header */}
        <div className="grid grid-cols-[28px_minmax(0,1fr)_70px] sm:grid-cols-[28px_minmax(0,1fr)_90px_90px_110px] items-center gap-2 border-b border-border-subtle bg-bg-surface px-3 py-2 text-xs text-text-secondary">
          <input
            type="checkbox"
            className="accent-accent"
            disabled={!data || data.entries.length === 0}
            checked={!!data && data.entries.length > 0 && data.entries.every((e) => selected.has(e.rel_path))}
            onChange={(ev) => {
              const want = ev.target.checked;
              for (const e of data?.entries ?? []) if (selected.has(e.rel_path) !== want) onToggle(e.rel_path, e.is_dir);
            }}
            aria-label="Sélectionner tout le dossier"
          />
          <span>Nom</span>
          <span className="hidden sm:block">Type</span>
          <span className="text-right">Taille</span>
          <span className="hidden text-right sm:block">Modifié</span>
        </div>

        <div className="max-h-[55vh] overflow-y-auto">
          {browse.isPending ? (
            <div className="flex items-center gap-2 p-4 text-sm text-text-muted">
              <Loader2 size={15} className="animate-spin" /> Lecture du dossier...
            </div>
          ) : browse.isError ? (
            <div className="p-4 text-sm text-warning">{browse.error.message}</div>
          ) : !data || data.entries.length === 0 ? (
            <div className="p-4 text-sm text-text-muted">Dossier vide.</div>
          ) : (
            data.entries.slice(0, visible).map((e) => (
              <div
                key={e.rel_path}
                className={`grid grid-cols-[28px_minmax(0,1fr)_70px] sm:grid-cols-[28px_minmax(0,1fr)_90px_90px_110px] items-center gap-2 border-b border-border-subtle/40 px-3 py-1.5 text-sm hover:bg-bg-hover ${
                  known.has(e.rel_path) ? "bg-bg-surface" : ""
                }`}
              >
                <input
                  type="checkbox"
                  className="accent-accent"
                  checked={selected.has(e.rel_path)}
                  onChange={() => onToggle(e.rel_path, e.is_dir)}
                  aria-label={`Sélectionner ${e.name}`}
                />
                <button
                  onClick={() => (e.is_dir ? setPath(e.rel_path) : onPreview(e))}
                  className="flex min-w-0 items-center gap-2 text-left"
                >
                  <KindIcon kind={e.kind} />
                  <span className="truncate">{e.name}</span>
                  {known.has(e.rel_path) && <CheckCheck size={14} aria-label="Déjà importé" className="shrink-0 text-success" />}
                </button>
                <span className="hidden truncate text-xs text-text-muted sm:block">
                  {e.is_dir ? `${e.child_count ?? "?"} élém.` : kindLabel(e.kind)}
                </span>
                <span className="text-right text-xs text-text-muted">
                  {e.is_dir ? "" : formatBytes(e.size_bytes)}
                </span>
                <span className="hidden items-center justify-end gap-1 text-right text-xs text-text-muted sm:flex">
                  {formatDate(e.mtime)}
                  {e.is_dir && <ChevronRight size={13} />}
                </span>
              </div>
            ))
          )}
          {data && data.entries.length > visible && (
            <div className="flex justify-center p-2">
              <Button variant="secondary" onClick={() => setVisible((v) => v + PAGE)}>
                Charger plus ({data.entries.length - visible} restants)
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
