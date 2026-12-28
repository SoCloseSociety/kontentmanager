import { useState } from "react";

import { cn } from "@/lib/cn";

/** A folder with shots sticking out; dashed and breathing while there is no project. */
export function FolderArt({ off }: { off: boolean }) {
  const line = off ? "stroke-text-muted" : "stroke-accent";
  const fill = off ? "fill-text-muted" : "fill-accent";
  return (
    <>
      <ellipse cx="70" cy="101" rx="50" ry="4" className="fill-black/50" />
      <path d="M22 88V24a6 6 0 0 1 6-6h24l9 10h51a6 6 0 0 1 6 6v54Z" className={cn("fill-bg-surface", line)} strokeWidth="2" />
      {!off && (
        <>
          <g transform="rotate(-7 52 30)">
            <rect x="34" y="16" width="38" height="30" rx="3" className="fill-bg-hover stroke-border-default" />
            <path d="m37 43 10-13 7 8 5-5 10 10Z" className="fill-accent opacity-50" />
          </g>
          <g transform="rotate(6 90 32)">
            <rect x="72" y="20" width="38" height="30" rx="3" className="fill-bg-hover stroke-border-default" />
            <path d="m87 27 10 6-10 6Z" className="fill-accent" />
          </g>
        </>
      )}
      <rect
        x="16"
        y="50"
        width="108"
        height="46"
        rx="8"
        className={cn("fill-bg-elevated", line, off && "breathe")}
        strokeWidth="2"
        strokeDasharray={off ? "5 5" : undefined}
      />
      <rect x="28" y="64" width="34" height="5" rx="2.5" className={cn(fill, off ? "opacity-30" : "opacity-90")} />
      <rect x="28" y="76" width="54" height="4" rx="2" className="fill-bg-hover" />
    </>
  );
}

const PRINTS = [
  { turn: "rotate(-11 70 56)", x: 14 },
  { turn: "rotate(9 70 56)", x: 46 },
  { turn: "rotate(-2 70 56)", x: 28 },
];

/** The project's latest shots as a pile of prints, the newest on top. */
export function PrintsArt({ covers, color, off }: { covers: string[]; color: string | null; off: boolean }) {
  const [broken, setBroken] = useState<string[]>([]);
  const shown = covers.filter((id) => !broken.includes(id));
  return (
    <>
      <ellipse cx="70" cy="103" rx="50" ry="4" className="fill-black/50" />
      {PRINTS.map(({ turn, x }, i) => {
        const front = i === PRINTS.length - 1;
        const cover = shown[PRINTS.length - 1 - i];
        return (
          <g key={turn} transform={turn} className={front && off ? "breathe" : undefined}>
            <rect
              x={x}
              y="20"
              width="82"
              height="70"
              rx="6"
              className={cn("fill-bg-elevated", !front ? "stroke-border-default" : off ? "stroke-text-muted" : "stroke-accent")}
              style={front && !off && color ? { stroke: color } : undefined}
              strokeWidth="2"
              strokeDasharray={front && off ? "5 5" : undefined}
            />
            <rect x={x + 6} y="26" width="70" height="50" rx="2" className="fill-bg-hover" />
            {front && <path d={`m${x + 10} 72 18-24 13 15 9-9 18 18Z`} className={off ? "fill-text-muted opacity-30" : "fill-accent opacity-60"} />}
            {cover && (
              <image
                href={`/api/thumbnails/${cover}`}
                x={x + 6}
                y="26"
                width="70"
                height="50"
                preserveAspectRatio="xMidYMid slice"
                onError={() => setBroken((prev) => [...prev, cover])}
              />
            )}
          </g>
        );
      })}
    </>
  );
}
