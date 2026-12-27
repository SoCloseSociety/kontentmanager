import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

/** Toggle pill: one direct gesture where a list of options would need two. */
export function Chip({ on, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { on: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-[10px] border px-3 py-1 text-xs transition-colors",
        on
          ? "border-accent bg-accent/8 text-text-primary"
          : "border-border-subtle bg-bg-surface text-text-secondary hover:border-accent hover:text-text-primary",
        className,
      )}
      {...props}
    />
  );
}
