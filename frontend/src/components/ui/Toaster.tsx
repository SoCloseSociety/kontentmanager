import { AlertTriangle, Check, Info, X } from "lucide-react";
import { useEffect, useState } from "react";

import { dismissToast, subscribeToasts, type Toast } from "@/lib/toast";

const ICON = { success: Check, error: AlertTriangle, info: Info };
const TONE = {
  success: "border-emerald-500/40 text-emerald-300",
  error: "border-red-500/40 text-red-300",
  info: "border-cyan-core/40 text-cyan-glow",
};

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => subscribeToasts(setToasts), []);

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {toasts.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-xl border bg-bg-elevated/95 px-3 py-2 text-sm shadow-lg backdrop-blur-xl ${TONE[t.kind]}`}
          >
            <Icon size={16} className="shrink-0" />
            <span className="flex-1 text-text-primary">{t.message}</span>
            <button onClick={() => dismissToast(t.id)} className="text-text-muted hover:text-text-primary">
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
