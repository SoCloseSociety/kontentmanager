import { Check, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/cn";

export type Station = {
  title: string;
  detail: string;
  to: string;
  /** off: nothing there yet; on: present; ok: safe; warn: needs attention. */
  state: "off" | "on" | "ok" | "warn";
  /** 0 to 100, drawn as the lit part of the object. */
  level: number;
};

type Props = {
  card: Station;
  library: Station;
  backup: Station;
  /** Percent while data moves on that leg, null when it is quiet. */
  copying: number | null;
  securing: number | null;
};

/** The living picture of the app: a card, the library, the second copy, and the data flowing between.
 *  Each object is a door to the page that handles it. */
export function OffloadScene({ card, library, backup, copying, securing }: Props) {
  return (
    <div className="flex flex-col items-stretch gap-1 md:flex-row md:items-center">
      <Object station={card} name="Support">
        <SdCard state={card.state} />
      </Object>
      <Cable percent={copying} linked={card.state !== "off"} label="Copie" />
      <Object station={library} name="Librairie">
        <Drive state={library.state} level={library.level} />
      </Object>
      <Cable percent={securing} linked={backup.level > 0} label="Deuxième copie" />
      <Object station={backup} name="Deuxième copie">
        <Drive state={backup.state} level={backup.level} external />
      </Object>
    </div>
  );
}

const STROKE = { off: "stroke-text-muted", on: "stroke-accent", ok: "stroke-success", warn: "stroke-warning" };
const FILL = { off: "fill-text-muted", on: "fill-accent", ok: "fill-success", warn: "fill-warning" };

function Object({ station, name, children }: { station: Station; name: string; children: ReactNode }) {
  return (
    <Link
      to={station.to}
      className="group flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-[14px] border border-transparent p-3 transition-colors hover:border-border-default hover:bg-white/3 md:flex-col md:flex-nowrap md:text-center"
    >
      <svg viewBox="0 0 140 110" className="h-16 w-20 shrink-0 md:h-32 md:w-44" fill="none" aria-hidden>
        {children}
      </svg>
      <span className="min-w-0 flex-1 basis-32 md:w-full md:flex-none">
        <span className="overline-label block text-text-muted max-sm:tracking-[0.06em]">{name}</span>
        <span className="mt-1 flex items-center gap-1.5 font-semibold md:justify-center">
          {station.state === "ok" && <Check size={15} className="shrink-0 text-success" />}
          {station.state === "warn" && <TriangleAlert size={15} className="shrink-0 text-warning" />}
          <span className="min-w-0 [overflow-wrap:anywhere]">{station.title}</span>
        </span>
        <span className="block text-sm text-text-secondary [overflow-wrap:anywhere]">{station.detail}</span>
      </span>
    </Link>
  );
}

export function SdCard({ state }: { state: Station["state"] }) {
  const off = state === "off";
  return (
    <>
      <ellipse cx="70" cy="101" rx="42" ry="4" className="fill-black/50" />
      <path
        d="M44 12h38l16 16v62a6 6 0 0 1-6 6H44a6 6 0 0 1-6-6V18a6 6 0 0 1 6-6Z"
        className={cn("fill-bg-elevated", STROKE[state], off && "breathe")}
        strokeWidth="2"
        strokeDasharray={off ? "5 5" : undefined}
      />
      {[48, 57, 66, 75].map((x) => (
        <rect key={x} x={x} y="19" width="5" height="14" rx="1.5" className={cn(FILL[state], off ? "opacity-30" : "opacity-90")} />
      ))}
      <rect x="47" y="48" width="42" height="30" rx="4" className="fill-bg-hover" />
      <path d="m62 56 14 7-14 7Z" className={cn(FILL[state], off && "opacity-30")} />
      <rect x="47" y="84" width="24" height="3" rx="1.5" className="fill-bg-hover" />
    </>
  );
}

export function Drive({ state, level, external = false }: { state: Station["state"]; level: number; external?: boolean }) {
  const off = state === "off";
  const lit = Math.round((Math.min(100, Math.max(0, level)) / 100) * 10);
  return (
    <>
      <ellipse cx="70" cy="101" rx="50" ry="4" className="fill-black/50" />
      {external ? (
        <path d="M70 8v14" className={cn(STROKE[state], off && "opacity-50")} strokeWidth="3" strokeLinecap="round" />
      ) : (
        // The library lives in the Mac: a screen above the disk.
        <>
          <rect x="34" y="6" width="72" height="42" rx="5" className={cn("fill-bg-elevated", STROKE[state])} strokeWidth="2" />
          <rect x="41" y="13" width="18" height="12" rx="2" className="fill-bg-hover" />
          <rect x="62" y="13" width="18" height="12" rx="2" className={cn(FILL[state], "opacity-60")} />
          <rect x="83" y="13" width="16" height="12" rx="2" className="fill-bg-hover" />
          <rect x="41" y="29" width="18" height="12" rx="2" className={cn(FILL[state], "opacity-35")} />
          <rect x="62" y="29" width="37" height="12" rx="2" className="fill-bg-hover" />
        </>
      )}
      <rect
        x="22"
        y={external ? 22 : 56}
        width="96"
        height={external ? 74 : 40}
        rx="8"
        className={cn("fill-bg-elevated", STROKE[state], off && "breathe")}
        strokeWidth="2"
        strokeDasharray={off ? "5 5" : undefined}
      />
      {external && (
        <>
          <circle cx="70" cy="50" r="17" className="fill-bg-surface stroke-bg-hover" strokeWidth="3" />
          <circle cx="70" cy="50" r="4" className={cn(FILL[state], off && "opacity-30")} />
        </>
      )}
      {Array.from({ length: 10 }, (_, i) => (
        <rect key={i} x={32 + i * 7.8} y={external ? 80 : 72} width="5" height="8" rx="1.5" className={i < lit ? FILL[state] : "fill-bg-hover"} />
      ))}
    </>
  );
}

/** Dashed until both ends are really connected: a card is plugged in, a second copy exists. */
function Cable({ percent, linked, label }: { percent: number | null; linked: boolean; label: string }) {
  const live = percent !== null;
  return (
    <div className="flex shrink-0 items-center gap-3 px-3 md:w-20 md:flex-col md:gap-1.5 md:px-0 lg:w-28" {...(live && { role: "progressbar", "aria-label": label, "aria-valuenow": Math.round(percent), "aria-valuemin": 0, "aria-valuemax": 100 })}>
      <span
        className={cn(
          "relative ml-9 block h-6 w-0.5 overflow-hidden md:ml-0 md:h-0.5 md:w-full",
          live ? "rounded-full bg-bg-hover md:h-1" : linked ? "rounded-full bg-accent/50" : "border-l-2 border-dashed border-border-default md:border-l-0 md:border-t-2",
        )}
      >
        {live && <span className="flow-dot absolute inset-y-0 left-0 hidden w-1/4 rounded-full bg-accent md:block" />}
        {live && <span className="absolute inset-0 bg-accent md:hidden" />}
      </span>
      <span className={cn("font-mono text-xs text-accent md:h-4", !live && "hidden md:invisible md:block")}>
        {Math.round(percent ?? 0)} %
      </span>
    </div>
  );
}
