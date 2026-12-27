import { Radio } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";

type Event = { id: number; type: string; payload: Record<string, unknown>; at: string };

export function Logs() {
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
          const parsed = JSON.parse(msg.data) as { type: string; payload: Record<string, unknown> };
          const evt: Event = {
            id: seq.current++,
            type: parsed.type,
            payload: parsed.payload,
            at: new Date().toISOString(),
          };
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
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Logs</h1>
        <p className="text-sm text-text-secondary">
          Événements temps réel émis par le backend local (fichier plus complet dans{" "}
            <code className="font-mono [overflow-wrap:anywhere]">~/Library/Logs/KontentManager/</code>).
        </p>
      </header>
      {events.length === 0 ? (
        <EmptyState
          icon={Radio}
          title="En écoute des événements"
          hint="Les actions du backend (détection, scan, import, compression) s'affichent ici en temps réel."
        />
      ) : (
      <Card className="font-mono text-xs">
        <div className="flex max-h-[70vh] flex-col gap-1 overflow-y-auto">
          {events.map((e) => (
            <div key={e.id} className="flex gap-2">
              <span className="text-text-muted">{e.at.slice(11, 19)}</span>
              <span className="shrink-0 text-violet-glow">{e.type}</span>
              <span className="min-w-0 truncate text-text-secondary" title={JSON.stringify(e.payload)}>{JSON.stringify(e.payload)}</span>
            </div>
          ))}
        </div>
      </Card>
      )}
    </div>
  );
}
