import { useEffect, useState } from "react";

export type ImportProgress = { done: number; total: number; filename: string } | null;

/** Live import progress from the backend event bus. Connects to /ws only while an import is running
 *  (`active`), reads the `ingest.started` / `ingest.progress` events the backend already emits, and
 *  resets when the import ends. The HTTP /run response stays authoritative for the final result; this
 *  is purely visual feedback so a multi-GB offload does not look frozen. */
export function useImportProgress(active: boolean): ImportProgress {
  const [progress, setProgress] = useState<ImportProgress>(null);

  useEffect(() => {
    if (!active) {
      setProgress(null);
      return;
    }
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onmessage = (msg) => {
      try {
        const { type, payload } = JSON.parse(msg.data) as {
          type: string;
          payload: Record<string, unknown>;
        };
        if (type === "ingest.started") {
          setProgress({ done: 0, total: Number(payload.total_files) || 0, filename: "" });
        } else if (type === "ingest.progress") {
          setProgress({
            done: Number(payload.done) || 0,
            total: Number(payload.total) || 0,
            filename: String(payload.filename ?? ""),
          });
        }
      } catch {
        // ignore malformed frames
      }
    };
    return () => ws.close();
  }, [active]);

  return progress;
}
