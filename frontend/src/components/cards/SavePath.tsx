import { ChevronRight, Folder, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { DiskIcon } from "@/components/ui/DiskIcon";
import { Gauge } from "@/components/ui/Gauge";
import type { Destination } from "@/lib/api-types";
import { formatBytes } from "@/lib/format";
import { diskName, type PathPart } from "@/lib/save-path";

type Props = {
  disk: Destination | undefined;
  parts: PathPart[];
  adding: number;
  warning: string | null;
};

/** The disk then each folder the import will create, so nobody has to guess where files end up. */
export function SavePath({ disk, parts, adding, warning }: Props) {
  const [open, setOpen] = useState(false);
  if (!disk) return <p className="text-sm text-warning">Aucun disque ne peut recevoir tes fichiers : branche un disque externe.</p>;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ol className="flex flex-wrap items-center gap-x-1 gap-y-2 text-sm" aria-label="Dossiers de destination">
        <li className="flex min-w-0 max-w-full items-center gap-2 rounded-[10px] border border-accent/50 bg-accent/8 px-2.5 py-1.5 font-semibold">
          <DiskIcon kind={disk.kind} className="shrink-0 text-accent" />
          <span className="min-w-0 truncate">{diskName(disk)}</span>
        </li>
        {parts.map((p) => (
          <li key={p.hint} className="flex min-w-0 max-w-full items-center gap-1">
            <ChevronRight size={14} className="shrink-0 text-text-muted" aria-hidden />
            <span
              title={p.hint}
              className={`flex min-w-0 items-center gap-1.5 rounded-[10px] border px-2.5 py-1.5 ${p.known ? "border-border-default bg-bg-surface" : "border-dashed border-border-default text-text-secondary"}`}
            >
              <Folder size={14} className="shrink-0 text-text-muted" />
              <span className="min-w-0 truncate">{p.label}</span>
            </span>
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-1.5">
        <Gauge free={disk.free_bytes} total={disk.total_bytes} adding={adding} />
        <span className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-text-secondary">
          {formatBytes(disk.free_bytes)} libres sur {diskName(disk)}
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-6 text-text-secondary underline-offset-2 hover:text-accent hover:underline">
            {open ? "Voir moins" : "Voir plus"}
          </button>
        </span>
      </div>
      {open && (
        <div className="flex flex-col gap-2 rounded-[10px] bg-bg-surface p-3 text-xs text-text-secondary">
          <p className="font-mono [overflow-wrap:anywhere]">{[disk.path, ...parts.map((p) => p.label)].join(" / ")}</p>
          <p>La date affichée est celle du fichier. À la copie, c'est la date de tournage inscrite dans chaque fichier qui compte.</p>
        </div>
      )}
      {warning && (
        <p role="status" className="flex items-start gap-2 text-sm text-warning">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" /> <span className="min-w-0">{warning}</span>
        </p>
      )}
    </div>
  );
}
