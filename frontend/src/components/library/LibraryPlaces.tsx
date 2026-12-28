import { FolderOpen } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DiskIcon } from "@/components/ui/DiskIcon";
import { useOpenFolder } from "@/hooks/queries/useLibrary";
import type { LibraryPlace } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

/** One line per disk holding imported files, each with a door to its folder. */
export function LibraryPlaces({ places }: { places: LibraryPlace[] }) {
  const open = useOpenFolder();
  const [paths, setPaths] = useState(false);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className="flex flex-col gap-2">
        {places.map((p) => (
          <li key={p.path} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2">
            <DiskIcon kind={p.kind} />
            <span className="min-w-0 flex-1 basis-36">
              <span className="block truncate text-sm font-semibold">{p.label}</span>
              <span className="block text-xs text-text-secondary">
                {plural(p.count, "fichier")} · {formatBytes(p.bytes)}
              </span>
              {p.missing > 0 && (
                <span className="block text-xs text-warning">{plural(p.missing, "fichier")} introuvable{p.missing > 1 ? "s" : ""} : déplacé{p.missing > 1 ? "s" : ""} ou effacé{p.missing > 1 ? "s" : ""}</span>
              )}
              {paths && <span className="mt-1 block font-mono text-xs text-text-secondary [overflow-wrap:anywhere]">{p.path}</span>}
            </span>
            {p.online ? (
              <Button variant="secondary" disabled={open.isPending} onClick={() => open.mutate(p.path)}>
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
