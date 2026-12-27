import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Says what this page is for and what to do next, instead of a blank screen. */
export function EmptyState({ icon: Icon, title, hint, action }: { icon: LucideIcon; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="vitrine flex flex-col items-center justify-center gap-3 rounded-[14px] border border-border-subtle px-6 py-16 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-[14px] border border-accent/40 bg-bg-elevated text-accent">
        <Icon size={28} />
      </span>
      <div className="font-semibold">{title}</div>
      {hint && <p className="max-w-sm text-sm text-text-secondary">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
