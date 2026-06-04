import type { HTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border-subtle bg-bg-elevated/60 p-5 backdrop-blur-xl transition-all duration-200 hover:border-violet-glow/40 hover:shadow-[0_8px_32px_rgba(139,92,246,0.2)]",
        className,
      )}
      {...props}
    />
  );
}
