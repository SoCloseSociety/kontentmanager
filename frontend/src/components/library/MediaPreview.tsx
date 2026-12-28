import { Calendar, Camera, CheckCheck, FolderOpen, Loader2, MapPin, Ruler, TriangleAlert, Wand2, X } from "lucide-react";
import { useState } from "react";

import { useViewer } from "@/components/library/useViewer";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Input";
import { useEnqueueCompression } from "@/hooks/queries/useCompression";
import { useRevealFile } from "@/hooks/queries/useLibrary";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, formatDuration, kindLabel } from "@/lib/format";
import { dayLabel } from "@/lib/media-groups";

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

  const reveal = useRevealFile();
  const closeButton = useViewer(onClose);

  return (
    <div
      role="dialog"
      aria-modal
      aria-label={file.original_name}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-full w-full max-w-5xl flex-col gap-4 overflow-y-auto rounded-[14px] border border-border-default bg-bg-deep p-4 shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{file.original_name}</h2>
            <button onClick={() => setShowPath(!showPath)} aria-expanded={showPath} className="min-h-6 text-left text-xs text-text-secondary underline-offset-2 hover:text-accent hover:underline">
              {showPath ? "Voir moins" : "Voir plus : l'emplacement exact"}
            </button>
            {showPath && <div className="font-mono text-xs text-text-secondary [overflow-wrap:anywhere]">{file.dest_path}</div>}
          </div>
          <button ref={closeButton} onClick={onClose} title="Fermer (Échap)" aria-label="Fermer" className="shrink-0 rounded-[10px] p-2 text-text-muted hover:bg-bg-surface">
            <X size={18} />
          </button>
        </div>

        <div className="vitrine flex min-h-40 shrink-0 items-center justify-center overflow-hidden rounded-[10px]">
          {failed ? (
            <div className="p-6 text-center text-sm text-text-secondary sm:p-12">
              Lecture impossible : disque débranché, fichier déplacé ou format non lu ici.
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
            <div className="p-6 text-center text-sm text-text-secondary sm:p-12">Pas d'aperçu pour ce type de fichier.</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
          <Badge tone="accent">{kindLabel(cat)}</Badge>
          <Badge tone={file.protected ? "success" : "warning"}>
            {file.protected ? <CheckCheck size={12} /> : <TriangleAlert size={12} />}
            {file.protected ? "En double" : "Un seul exemplaire"}
          </Badge>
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
              <Calendar size={13} /> {dayLabel(file.capture_date.slice(0, 10))}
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
          <Button variant="secondary" className="ml-auto" disabled={reveal.isPending} onClick={() => reveal.mutate(file.id)}>
            <FolderOpen size={15} /> Montrer dans le Finder
          </Button>
        </div>

        {isVideo && !file.is_compressed && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
            <span className="text-xs text-text-secondary">Réduire la taille (H.265)</span>
            <Select
              aria-label="Réglage de compression"
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
            >
              {PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                  {file.recommended_preset === p.key ? " (conseillé)" : ""}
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
            <span className="text-xs text-text-secondary">L'original est gardé.</span>
          </div>
        )}
      </div>
    </div>
  );
}
