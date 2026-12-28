import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useState } from "react";

import { useViewer } from "@/components/library/useViewer";
import { kindLabel } from "@/lib/format";

type Item = { src: string; name: string; kind: string };

type Props = {
  item: Item;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
};

/** Generic full-screen viewer used for media that is not (yet) an ingested library row, e.g. files
 *  still on a card being browsed before import. */
export function Lightbox({ item, onClose, onPrev, onNext }: Props) {
  const [failed, setFailed] = useState(false);
  const closeButton = useViewer(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // On a player the arrows seek.
      if (e.target instanceof HTMLMediaElement) return;
      if (e.key === "ArrowLeft") onPrev?.();
      else if (e.key === "ArrowRight") onNext?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrev, onNext]);

  // Reset the load-error state whenever the shown item changes.
  useEffect(() => setFailed(false), [item.src]);

  const isVideo = item.kind === "video";
  const isAudio = item.kind === "audio";

  return (
    <div role="dialog" aria-modal aria-label={item.name} className="vitrine fixed inset-0 z-50 flex flex-col" onClick={onClose}>
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="truncate text-sm font-semibold">{item.name}</span>
          <span className="shrink-0 text-xs text-text-secondary">{kindLabel(item.kind)}</span>
        </span>
        <button ref={closeButton} onClick={onClose} title="Fermer (Échap)" aria-label="Fermer" className="shrink-0 rounded-[10px] p-2 text-text-muted hover:bg-bg-surface">
          <X size={20} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4" onClick={(e) => e.target !== e.currentTarget && e.stopPropagation()}>
        {onPrev && (
          <button
            onClick={onPrev}
            aria-label="Précédent"
            className="absolute left-2 z-10 rounded-full border border-border-default bg-bg-surface/80 p-2 hover:border-accent hover:bg-bg-surface"
          >
            <ChevronLeft size={22} />
          </button>
        )}
        {failed ? (
          <div className="max-w-md p-8 text-center text-sm text-text-secondary">
            Pas d'aperçu pour ce fichier. Tu peux quand même l'importer.
          </div>
        ) : isVideo ? (
          <video src={item.src} controls autoPlay onError={() => setFailed(true)} className="max-h-full max-w-full" />
        ) : isAudio ? (
          <audio src={item.src} controls autoPlay onError={() => setFailed(true)} className="w-2/3" />
        ) : (
          <img
            src={item.src}
            alt={item.name}
            onError={() => setFailed(true)}
            className="max-h-full max-w-full object-contain"
          />
        )}
        {onNext && (
          <button
            onClick={onNext}
            aria-label="Suivant"
            className="absolute right-2 z-10 rounded-full border border-border-default bg-bg-surface/80 p-2 hover:border-accent hover:bg-bg-surface"
          >
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>
  );
}
