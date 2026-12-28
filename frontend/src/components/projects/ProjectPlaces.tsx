import { FolderOpen, HardDrive } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DiskIcon } from "@/components/ui/DiskIcon";
import { useRevealFile } from "@/hooks/queries/useLibrary";
import type { FileRow, LibraryPlace } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

function commonFolder(files: FileRow[]): string {
  const [first = [], ...rest] = files.map((f) => folderOf(f.dest_path).split("/"));
  let depth = first.length;
  for (const parts of rest) while (parts.slice(0, depth).join("/") !== first.slice(0, depth).join("/")) depth--;
  return first.slice(0, depth).join("/");
}

const placeOf = (path: string, places: LibraryPlace[]) =>
  places.filter((p) => path.startsWith(`${p.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];

/** One line per disk holding this project, each with a door to its folder. */
export function ProjectPlaces({ files, places, partial }: { files: FileRow[]; places: LibraryPlace[]; partial: boolean }) {
  const reveal = useRevealFile();
  const [paths, setPaths] = useState(false);
  const disks = places.map((place) => ({ place, items: files.filter((f) => placeOf(f.dest_path, places) === place) })).filter((d) => d.items.length > 0);
  if (disks.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {disks.map(({ place, items }) => (
          <li key={place.path} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2">
            <DiskIcon kind={place.kind} />
            <span className="min-w-0 flex-1 basis-36">
              <span className="block truncate text-sm font-semibold">{place.label}</span>
              <span className="block text-xs text-text-secondary">
                {partial && "au moins "}
                {plural(items.length, "fichier")} · {formatBytes(items.reduce((n, f) => n + f.size_bytes, 0))}
              </span>
              {paths && <span className="mt-1 block font-mono text-xs text-text-secondary [overflow-wrap:anywhere]">{commonFolder(items)}</span>}
            </span>
            {place.online ? (
              <Button variant="secondary" aria-label={`Ouvrir le dossier sur ${place.label}`} disabled={reveal.isPending} onClick={() => reveal.mutate(items[0].id)}>
                <FolderOpen size={15} /> Ouvrir
              </Button>
            ) : (
              <Badge tone="warning">Débranché</Badge>
            )}
          </li>
        ))}
      </ul>
      <button onClick={() => setPaths(!paths)} aria-expanded={paths} className="min-h-6 w-fit text-xs text-text-secondary underline-offset-2 hover:text-accent hover:underline">
        {paths ? "Voir moins" : "Voir plus : les dossiers exacts"}
      </button>
    </div>
  );
}

/** The real folders behind one day of files: usually one, more with several cameras or disks. */
export function DayFolders({ files, places }: { files: FileRow[]; places: LibraryPlace[] }) {
  const reveal = useRevealFile();
  const folders = new Map<string, FileRow>();
  for (const f of files) if (!folders.has(folderOf(f.dest_path))) folders.set(folderOf(f.dest_path), f);
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary" aria-label="Dossiers sur le disque">
      {[...folders].map(([folder, file]) => {
        const place = placeOf(file.dest_path, places);
        const text = `${place ? `${place.label} · ` : ""}${folder.split("/").slice(-2).join(" / ")}`;
        return (
          <li key={folder} className="min-w-0 max-w-full">
            {place && !place.online ? (
              <span title={folder} className="flex min-h-6 min-w-0 items-center gap-1.5">
                <HardDrive size={13} className="shrink-0 text-text-muted" />
                <span className="min-w-0 truncate">{text}</span>
                <span className="shrink-0 text-warning">débranché</span>
              </span>
            ) : (
              <button
                title={folder}
                aria-label={`Montrer ${text} dans le Finder`}
                onClick={() => reveal.mutate(file.id)}
                className="flex min-h-6 max-w-full items-center gap-1.5 hover:text-accent"
              >
                <FolderOpen size={13} className="shrink-0 text-text-muted" />
                <span className="min-w-0 truncate">{text}</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
