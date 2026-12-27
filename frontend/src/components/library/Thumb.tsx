import { FileText, ImageOff, Music } from "lucide-react";
import { useState } from "react";

const PICTURED = new Set(["video", "photo", "raw", "audio"]);

/** Thumbnail with an icon fallback. Kinds that never have a picture are not even requested. */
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
  // Keyed by src so a reused tile retries when it shows another file.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const pictured = PICTURED.has(kind ?? "");
  if (pictured && failedSrc !== src) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailedSrc(src)}
        className={`w-full rounded-[10px] object-cover ${className}`}
      />
    );
  }
  const Icon = kind === "audio" ? Music : pictured ? ImageOff : FileText;
  return (
    <div
      role="img"
      aria-label={name}
      className={`flex w-full items-center justify-center rounded-[10px] bg-bg-hover text-text-muted ${className}`}
    >
      <Icon size={22} />
    </div>
  );
}
