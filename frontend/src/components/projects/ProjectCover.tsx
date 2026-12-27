import { FolderOpen } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/cn";

/** The project in pictures: up to four of its latest shots, or its colour when it has none. */
export function ProjectCover({ covers, color, className }: { covers: string[]; color: string | null; className?: string }) {
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const shown = covers.filter((id) => !broken.has(id));
  const shots = shown.length >= 4 ? shown.slice(0, 4) : shown.slice(0, 1);
  return (
    <div
      className={cn("vitrine relative grid h-32 gap-0.5 overflow-hidden", shots.length > 1 && "grid-cols-2 grid-rows-2", className)}
      style={{ borderBottom: `2px solid ${color ?? "var(--color-accent)"}` }}
    >
      {shots.length === 0 && (
        <span className="flex items-center justify-center text-text-muted">
          <FolderOpen size={26} style={{ color: color ?? undefined }} />
        </span>
      )}
      {shots.map((id) => (
        <img
          key={id}
          src={`/api/thumbnails/${id}`}
          alt=""
          loading="lazy"
          onError={() => setBroken((prev) => new Set(prev).add(id))}
          className="h-full min-h-0 w-full object-cover"
        />
      ))}
    </div>
  );
}
