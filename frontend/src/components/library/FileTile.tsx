import { FolderOpen } from "lucide-react";

import { MediaTile } from "@/components/library/MediaTile";
import { useRevealFile } from "@/hooks/queries/useLibrary";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, formatDuration, kindLabel } from "@/lib/format";

export function FileTile({ file: f, onOpen }: { file: FileRow; onOpen: () => void }) {
  const reveal = useRevealFile();
  return (
    <MediaTile
      src={`/api/thumbnails/${f.id}`}
      name={f.original_name}
      kind={f.file_category}
      mark={f.duration_sec ? formatDuration(f.duration_sec) : null}
      meta={`${f.is_compressed ? "H.265" : kindLabel(f.file_category)} · ${formatBytes(f.size_bytes)}`}
      extra={f.camera_model ?? ""}
      onOpen={onOpen}
      action={
        <button
          title="Montrer dans le Finder"
          aria-label={`Montrer ${f.original_name} dans le Finder`}
          onClick={() => reveal.mutate(f.id)}
          className="absolute bottom-2 right-2 rounded-[10px] p-2 text-text-muted hover:bg-bg-hover hover:text-accent"
        >
          <FolderOpen size={15} />
        </button>
      }
    />
  );
}
