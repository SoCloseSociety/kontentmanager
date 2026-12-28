import { cn } from "@/lib/cn";

type State = "off" | "on" | "busy" | "warn";

const STROKE = { off: "stroke-text-muted", on: "stroke-accent", busy: "stroke-accent", warn: "stroke-warning" };
const FILL = { off: "fill-text-muted", on: "fill-accent", busy: "fill-accent", warn: "fill-warning" };

/** A reel of film and the lighter one made beside it. The small one is as wide as the real ratio. */
export function PressArt({ state, ratio }: { state: State; ratio: number | null }) {
  const off = state === "off";
  const light = Math.round(Math.min(1, Math.max(0.3, ratio ?? 0.5)) * 88);
  return (
    <>
      <ellipse cx="70" cy="103" rx="52" ry="4" className="fill-black/50" />
      <Film x={26} y={8} width={88} height={42} stroke={STROKE[state]} fill={FILL[state]} dim={off} />
      <path d="M70 55v7m-5-4 5 5 5-5" className={cn(STROKE[state], state === "busy" && "breathe")} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <g className={cn((off || state === "busy") && "breathe")}>
        <Film x={70 - light / 2} y={69} width={light} height={28} stroke={STROKE[state]} fill={FILL[state]} dim={off} dashed={off || state === "busy"} />
      </g>
    </>
  );
}

type FilmProps = { x: number; y: number; width: number; height: number; stroke: string; fill: string; dim: boolean; dashed?: boolean };

function Film({ x, y, width, height, stroke, fill, dim, dashed }: FilmProps) {
  const holes = Math.max(2, Math.floor((width - 6) / 10));
  const step = (width - 8) / holes;
  const cy = y + height / 2;
  return (
    <>
      <rect x={x} y={y} width={width} height={height} rx="5" className={cn("fill-bg-elevated", stroke)} strokeWidth="2" strokeDasharray={dashed ? "5 5" : undefined} />
      {Array.from({ length: holes }, (_, i) => (
        <g key={i} className="fill-bg-hover">
          <rect x={x + 4 + i * step + (step - 5) / 2} y={y + 4} width="5" height="4" rx="1" />
          <rect x={x + 4 + i * step + (step - 5) / 2} y={y + height - 8} width="5" height="4" rx="1" />
        </g>
      ))}
      <path d={`m${x + width / 2 - 4} ${cy - 5} 10 5-10 5Z`} className={cn(fill, dim && "opacity-30")} />
    </>
  );
}
