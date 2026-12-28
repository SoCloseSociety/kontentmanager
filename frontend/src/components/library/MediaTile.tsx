import { Check, CheckCheck, Play } from "lucide-react";
import type { ReactNode } from "react";

import { Thumb } from "@/components/library/Thumb";
import { cn } from "@/lib/cn";

/** Shared by every grid of files, and by its loading placeholder. */
export const tileGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-3";

const TAIL = 10;

type Props = {
  src: string;
  name: string;
  kind: string | null | undefined;
  /** Second line: type and size. */
  meta: string;
  /** Third line, when the grid has one for every tile. */
  extra?: string;
  /** Short text over the picture: a duration, a format. */
  mark?: string | null;
  imported?: boolean;
  selected?: boolean;
  onToggle?: (range: boolean) => void;
  onOpen: () => void;
  action?: ReactNode;
};

/** One file as a picture first. The corner selects, the rest opens. */
export function MediaTile({ src, name, kind, meta, extra, mark, imported, selected, onToggle, onOpen, action }: Props) {
  const playable = kind === "video" || kind === "audio";
  return (
    <article
      className={cn(
        "group relative min-w-0 overflow-hidden rounded-[14px] border bg-bg-deep transition-colors focus-within:border-accent hover:border-accent",
        selected ? "border-accent ring-1 ring-accent" : "border-border-subtle",
      )}
    >
      <button onClick={onOpen} title={name} className="block w-full text-left">
        <span className="vitrine relative block">
          <Thumb src={src} name={name} kind={kind} className="aspect-[4/3] rounded-none" />
          <span className="absolute inset-x-2 bottom-2 flex items-end justify-between gap-2">
            {playable ? (
              <span className="flex h-7 min-w-7 items-center justify-center gap-1 rounded-full bg-bg-void/80 px-2 font-mono text-xs">
                <Play size={12} className="shrink-0" /> {mark}
              </span>
            ) : (
              <span />
            )}
            {imported && (
              <span className="flex min-w-0 items-center gap-1 rounded-full bg-bg-void/80 px-2 py-1 text-xs text-success">
                <CheckCheck size={12} className="shrink-0" /> <span className="truncate">Importé</span>
              </span>
            )}
          </span>
        </span>
        <span className={cn("block px-3 py-2.5", !!action && "pr-11")}>
          {/* Camera names differ by their last digits: cut the middle, never the end. */}
          <span className="flex min-w-0 text-sm">
            <span className="truncate">{name.slice(0, -TAIL)}</span>
            <span className="shrink-0">{name.slice(-TAIL)}</span>
          </span>
          <span className="block truncate text-xs text-text-secondary">{meta}</span>
          {extra !== undefined && <span className="block h-4 truncate text-xs text-text-muted">{extra}</span>}
        </span>
      </button>
      {onToggle && (
        <button
          onClick={(e) => onToggle(e.shiftKey)}
          aria-pressed={!!selected}
          aria-label={`${selected ? "Désélectionner" : "Sélectionner"} ${name}`}
          title="Sélectionner (Maj+clic pour une plage)"
          className="vitrine absolute left-0 top-0 flex h-11 w-11 items-center justify-center !bg-transparent !bg-none"
        >
          <span
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors",
              selected ? "border-accent bg-accent text-on-primary" : "border-text-primary/80 bg-bg-void/60 text-transparent group-hover:border-accent",
            )}
          >
            <Check size={14} strokeWidth={3} />
          </span>
        </button>
      )}
      {action}
    </article>
  );
}
