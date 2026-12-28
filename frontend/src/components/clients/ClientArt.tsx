import { cn } from "@/lib/cn";

/** A client folder holding its projects: one sheet per project already filed, up to three. */
export function ClientArt({ clients, filed }: { clients: number; filed: number }) {
  const off = clients === 0;
  const stroke = off ? "stroke-text-muted" : "stroke-accent";
  return (
    <>
      <ellipse cx="70" cy="103" rx="50" ry="4" className="fill-black/50" />
      <path d="M22 30a6 6 0 0 1 6-6h24l8 9h52a6 6 0 0 1 6 6v53a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6Z" className={cn("fill-bg-surface", stroke)} strokeWidth="2" />
      {[0, 1, 2].slice(0, Math.min(3, filed)).map((i) => (
        <g key={i}>
          <rect x={34 + i * 8} y={12 + i * 11} width={72 - i * 8} height="50" rx="4" className="fill-bg-elevated stroke-border-default" strokeWidth="1.5" />
          <rect x={40 + i * 8} y={17 + i * 11} width="22" height="3.5" rx="1.75" className="fill-accent opacity-70" />
        </g>
      ))}
      <path
        d="M20 54h100l-5 39a6 6 0 0 1-6 5H31a6 6 0 0 1-6-5Z"
        className={cn("fill-bg-elevated", stroke, off && "breathe")}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeDasharray={off ? "5 5" : undefined}
      />
      <circle cx="70" cy="71" r="6" className={off ? "fill-text-muted opacity-30" : "fill-accent"} />
      <path d="M58 89a12 10 0 0 1 24 0Z" className={off ? "fill-text-muted opacity-30" : "fill-accent"} />
    </>
  );
}
