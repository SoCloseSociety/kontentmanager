import { FolderOpen, Play } from "lucide-react";

import { Thumb } from "@/components/library/Thumb";
import { useRevealFile } from "@/hooks/queries/useLibrary";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, kindLabel } from "@/lib/format";

/** Shared by every grid of files, and by its loading placeholder. */
export const tileGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-3";

export function FileTile({ file: f, onOpen }: { file: FileRow; onOpen: () => void }) {
  const reveal = useRevealFile();
  const playable = f.file_category === "video" || f.file_category === "audio";
  return (
    <article className="group relative min-w-0 overflow-hidden rounded-[14px] border border-border-subtle bg-bg-deep transition-colors focus-within:border-accent hover:border-accent">
      <button onClick={onOpen} className="block w-full text-left">
        <span className="vitrine relative block">
          <Thumb src={`/api/thumbnails/${f.id}`} name={f.original_name} kind={f.file_category} className="h-32 rounded-none" />
          {playable && (
            <span className="absolute bottom-2 left-2 flex h-7 w-7 items-center justify-center rounded-full bg-bg-void/80 text-text-primary">
              <Play size={13} />
            </span>
          )}
        </span>
        <span className="block p-3 pr-10">
          <span className="block truncate text-sm" title={f.original_name}>{f.original_name}</span>
          <span className="block truncate text-xs text-text-secondary">
            {f.is_compressed ? "H.265" : kindLabel(f.file_category)} · {formatBytes(f.size_bytes)}
          </span>
          <span className="block h-4 truncate text-xs text-text-muted">{f.camera_model}</span>
        </span>
      </button>
      <button
        title="Montrer dans le Finder"
        aria-label={`Montrer ${f.original_name} dans le Finder`}
        onClick={() => reveal.mutate(f.id)}
        className="absolute bottom-2 right-2 rounded-[10px] p-1.5 text-text-muted hover:bg-bg-hover hover:text-accent"
      >
        <FolderOpen size={15} />
      </button>
    </article>
  );
}
