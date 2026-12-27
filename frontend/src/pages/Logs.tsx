import { CircleCheck, CircleSlash, HardDrive, History, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHead } from "@/components/ui/PageHead";
import { useImportHistory } from "@/hooks/queries/useIngest";
import type { PastImport } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

const OUTCOME: Record<string, { label: string; icon: typeof History; tone: string }> = {
  completed: { label: "Terminé", icon: CircleCheck, tone: "text-success" },
  running: { label: "En cours", icon: Loader2, tone: "text-accent" },
  cancelled: { label: "Arrêté", icon: CircleSlash, tone: "text-text-secondary" },
};
const INCOMPLETE = { label: "Incomplet", icon: TriangleAlert, tone: "text-warning" };

const when = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}Z`).toLocaleString("fr-FR", options);

export function Logs() {
  const { data: imports = [], isSuccess } = useImportHistory();
  const [live, setLive] = useState(false);
  const days = new Map<string, PastImport[]>();
  for (const i of imports) {
    const day = when(i.started_at, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    days.set(day, [...(days.get(day) ?? []), i]);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Historique">Chaque import, du plus récent au plus ancien.</PageHead>

      {isSuccess && imports.length === 0 && (
        <EmptyState
          icon={History}
          title="Aucun import pour l'instant"
          hint="Tes imports s'inscrivent ici, avec leur résultat."
          action={<Link to="/cards" className={buttonClass("primary")}><HardDrive size={15} /> Voir les supports</Link>}
        />
      )}

      {[...days.entries()].map(([day, items]) => (
        <Card key={day}>
          <h2 className="mb-1 text-sm font-semibold first-letter:uppercase">{day}</h2>
          <ul className="flex flex-col divide-y divide-border-subtle">
            {items.map((i) => {
              const o = OUTCOME[i.status ?? ""] ?? INCOMPLETE;
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
                  <span className="font-mono text-xs text-text-muted">{when(i.started_at, { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="min-w-0 flex-1 basis-40 truncate">{i.volume_name ?? "Support inconnu"}</span>
                  <span className="text-text-secondary">
                    {plural(i.total_files ?? 0, "fichier")} · {formatBytes(i.total_bytes ?? 0)}
                  </span>
                  <span className={`flex items-center gap-1.5 ${o.tone}`}>
                    <o.icon size={15} className={i.status === "running" ? "animate-spin" : ""} /> {o.label}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      <div className="flex flex-col gap-3">
        <button onClick={() => setLive((v) => !v)} aria-expanded={live} className="w-fit text-sm text-accent hover:underline">
          {live ? "Voir moins" : "Voir plus : journal technique en direct"}
        </button>
        {live && <LiveEvents />}
      </div>
    </div>
  );
}

type Event = { id: number; type: string; payload: Record<string, unknown>; at: string };

function LiveEvents() {
  const [events, setEvents] = useState<Event[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connect = () => {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/ws`);
      ws.onmessage = (msg) => {
        try {
          const { type, payload } = JSON.parse(msg.data) as Pick<Event, "type" | "payload">;
          const evt = { id: seq.current++, type, payload, at: new Date().toLocaleTimeString("fr-FR") };
          setEvents((prev) => [evt, ...prev].slice(0, 200));
        } catch {
          // ignore malformed
        }
      };
      // Reconnect on drop so the live feed survives a backend restart.
      ws.onclose = () => {
        if (!closed) retry = setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closed = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, []);

  return (
    <Card className="flex flex-col gap-2 text-xs">
      <p className="text-text-secondary [overflow-wrap:anywhere]">
        Journal complet dans <code className="font-mono">~/Library/Logs/KontentManager/</code>
      </p>
      {events.length === 0 ? (
        <p className="text-text-muted">En écoute.</p>
      ) : (
        <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto font-mono">
          {events.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-x-2">
              <span className="text-text-muted">{e.at}</span>
              <span className="text-accent">{e.type}</span>
              <span className="min-w-0 flex-1 basis-52 truncate text-text-secondary" title={JSON.stringify(e.payload)}>{JSON.stringify(e.payload)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
