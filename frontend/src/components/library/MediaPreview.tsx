import { Calendar, Camera, Loader2, MapPin, Ruler, Wand2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Input";
import { useEnqueueCompression } from "@/hooks/queries/useCompression";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, formatDuration, kindLabel } from "@/lib/format";

const PRESETS = [
  { key: "archive", label: "Archive (qualité max)" },
  { key: "balanced", label: "Équilibré" },
  { key: "aggressive", label: "Gain de place" },
];

type Props = {
  file: FileRow;
  onClose: () => void;
};

export function MediaPreview({ file, onClose }: Props) {
  const src = `/api/library/media/${file.id}`;
  const cat = file.file_category;
  const isVideo = cat === "video";
  const isAudio = cat === "audio";
  const isImage = cat === "photo" || cat === "raw";

  const enqueue = useEnqueueCompression();
  const [preset, setPreset] = useState<string>(file.recommended_preset ?? "balanced");
  const queued = enqueue.isSuccess;
  const [showPath, setShowPath] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-label={file.original_name}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-full w-full max-w-5xl flex-col gap-4 overflow-y-auto rounded-[14px] border border-border-default bg-bg-deep p-5 shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="truncate text-lg font-semibold">{file.original_name}</div>
            {showPath ? (
              <div className="font-mono text-xs text-text-muted [overflow-wrap:anywhere]">{file.dest_path}</div>
            ) : (
              <button onClick={() => setShowPath(true)} className="text-xs text-text-muted hover:text-accent">
                Voir l'emplacement
              </button>
            )}
          </div>
          <button onClick={onClose} aria-label="Fermer" className="rounded-[10px] p-1 text-text-muted hover:bg-bg-surface">
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[10px] vitrine">
          {failed ? (
            <div className="p-12 text-center text-sm text-text-muted">
              Lecture impossible : fichier absent du disque, disque débranché ou format non pris en charge.
            </div>
          ) : isVideo ? (
            <video src={src} controls autoPlay onError={() => setFailed(true)} className="max-h-[60vh] w-full" />
          ) : isAudio ? (
            <div className="flex w-full flex-col items-center gap-4 p-8">
              <img src={`/api/thumbnails/${file.id}`} alt="" className="h-32 w-full rounded-[10px] object-cover opacity-80" />
              <audio src={src} controls onError={() => setFailed(true)} className="w-full" />
            </div>
          ) : isImage ? (
            // RAW cannot be decoded by the browser; show its generated preview instead of the raw file.
            <img
              src={cat === "raw" ? `/api/thumbnails/${file.id}` : src}
              alt={file.original_name}
              onError={() => setFailed(true)}
              className="max-h-[60vh] w-full object-contain"
            />
          ) : (
            <div className="p-12 text-sm text-text-muted">Aperçu indisponible pour ce type de fichier.</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <Badge tone="accent">{kindLabel(cat)}</Badge>
          <span>{formatBytes(file.size_bytes)}</span>
          {file.camera_model && (
            <span className="flex items-center gap-1">
              <Camera size={13} /> {file.camera_make ? `${file.camera_make} ` : ""}
              {file.camera_model}
            </span>
          )}
          {file.width && file.height && (
            <span className="flex items-center gap-1">
              <Ruler size={13} /> {file.width}x{file.height}
            </span>
          )}
          {file.duration_sec != null && <span>{formatDuration(file.duration_sec)}</span>}
          {file.capture_date && (
            <span className="flex items-center gap-1">
              <Calendar size={13} /> {file.capture_date.slice(0, 10)}
            </span>
          )}
          {file.gps_lat != null && file.gps_lng != null && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${file.gps_lat}&mlon=${file.gps_lng}#map=14/${file.gps_lat}/${file.gps_lng}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 text-accent hover:underline"
            >
              <MapPin size={13} /> {file.gps_lat.toFixed(4)}, {file.gps_lng.toFixed(4)}
            </a>
          )}
        </div>

        {isVideo && !file.is_compressed && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
            <span className="text-xs text-text-secondary">Compression H.265 :</span>
            <Select
              aria-label="Réglage de compression"
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
            >
              {PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                  {file.recommended_preset === p.key ? " - recommandé" : ""}
                </option>
              ))}
            </Select>
            <Button
              variant="secondary"
              disabled={enqueue.isPending || queued}
              onClick={() => enqueue.mutate({ file_id: file.id, preset })}
            >
              {enqueue.isPending ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />}
              {queued ? "En file" : "Compresser"}
            </Button>
            <span className="text-xs text-text-muted">Non destructif, l'original est conservé.</span>
          </div>
        )}
      </div>
    </div>
  );
}
