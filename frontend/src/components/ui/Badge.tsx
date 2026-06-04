import type { HTMLAttributes } from "react";

import { cn } from "@/lib/cn";

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: "default" | "violet" | "cyan" | "success" | "warning" | "danger";
};

const tones: Record<NonNullable<BadgeProps["tone"]>, string> = {
  default: "bg-bg-surface text-text-secondary border border-border-default",
  violet: "bg-violet-core/15 text-violet-glow border border-violet-core/40",
  cyan: "bg-cyan-core/15 text-cyan-glow border border-cyan-core/40",
  success: "bg-success/15 text-success border border-success/40",
  warning: "bg-warning/15 text-warning border border-warning/40",
  danger: "bg-danger/15 text-danger border border-danger/40",
};

export function Badge({ tone = "default", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px]",
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
