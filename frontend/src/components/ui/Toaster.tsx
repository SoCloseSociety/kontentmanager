import { AlertTriangle, Check, Info, X } from "lucide-react";
import { useEffect, useState } from "react";

import { dismissToast, subscribeToasts, type Toast } from "@/lib/toast";

const ICON = { success: Check, error: AlertTriangle, info: Info };
const TONE = {
  success: "border-success/40 text-success",
  error: "border-warning/40 text-warning",
  info: "border-accent/40 text-accent",
};

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setToasts), []);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-[10px] border bg-bg-elevated px-3 py-2.5 text-sm shadow-[var(--shadow-float)] ${TONE[t.kind]}`}
          >
            <Icon size={16} className="shrink-0" />
            <span className="min-w-0 flex-1 text-text-primary [overflow-wrap:anywhere]">{t.message}</span>
            <button onClick={() => dismissToast(t.id)} aria-label="Fermer" className="text-text-muted hover:text-text-primary">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
