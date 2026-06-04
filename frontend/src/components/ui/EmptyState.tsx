import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Consistent, friendly empty state used across pages: a soft sonar-tinted icon, a title, a hint,
 *  and optional action. Keeps the app feeling calm and intentional rather than blank. */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-subtle bg-bg-elevated/30 px-6 py-14 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-violet-core/10">
        <Icon size={26} className="text-violet-glow" />
      </div>
      <div className="font-display text-base font-semibold">{title}</div>
      {hint && <p className="max-w-sm text-sm text-text-muted">{hint}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
