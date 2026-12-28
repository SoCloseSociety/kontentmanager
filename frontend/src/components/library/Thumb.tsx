import { FileText, Film, Image, ImageOff, Music } from "lucide-react";
import { useState } from "react";

const PICTURED = new Set(["video", "photo", "raw", "audio"]);
const WAITING = { video: Film, audio: Music, photo: Image, raw: Image } as const;

/** Thumbnail with an icon while it is being made and when it cannot be. Kinds that never have a
 *  picture are not even requested. */
export function Thumb({
  src,
  name,
  kind,
  className = "h-32",
}: {
  src: string;
  name: string;
  kind: string | null | undefined;
  className?: string;
}) {
  // Keyed by src so a reused tile starts over when it shows another file.
  const [state, setState] = useState<{ src: string; loaded: boolean } | null>(null);
  const pictured = PICTURED.has(kind ?? "");
  const mine = state?.src === src ? state : null;
  if (pictured && (!mine || mine.loaded)) {
    const Icon = WAITING[kind as keyof typeof WAITING];
    return (
      <span className={`relative block w-full overflow-hidden rounded-[10px] bg-bg-hover ${className}`}>
        {!mine && (
          <span className="absolute inset-0 flex items-center justify-center text-text-muted" aria-hidden>
            <Icon size={22} className="breathe" />
          </span>
        )}
        <img
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          onLoad={() => setState({ src, loaded: true })}
          onError={() => setState({ src, loaded: false })}
          className={`relative h-full w-full object-cover transition-opacity duration-300 ${mine ? "opacity-100" : "opacity-0"}`}
        />
      </span>
    );
  }
  const Icon = kind === "audio" ? Music : pictured ? ImageOff : FileText;
  return (
    <span
      role="img"
      aria-label={name}
      className={`flex w-full items-center justify-center rounded-[10px] bg-bg-hover text-text-muted ${className}`}
    >
      <Icon size={22} />
    </span>
  );
}
