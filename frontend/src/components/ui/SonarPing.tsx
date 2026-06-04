import { cn } from "@/lib/cn";

export function SonarPing({ className, size = 64 }: { className?: string; size?: number }) {
  return (
    <div className={cn("relative", className)} style={{ width: size, height: size }}>
      <span className="sonar-ping" />
      <span className="sonar-ping delay-1" />
      <span className="sonar-ping delay-2" />
      <div
        className="absolute inset-0 rounded-full"
        style={{ background: "var(--gradient-primary)" }}
      />
    </div>
  );
}
