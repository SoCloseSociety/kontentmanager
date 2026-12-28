import { ChevronRight, CircleCheck, CircleSlash, HardDrive, Loader2, TriangleAlert, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Showcase } from "@/components/ui/Showcase";
import { useCards } from "@/hooks/queries/useCards";
import { useImportHistory, useImportRuns } from "@/hooks/queries/useIngest";
import type { PastImport } from "@/lib/api-types";
import { formatBytes, formatDuration, plural } from "@/lib/format";
import { dayKey, groupByDay } from "@/lib/media-groups";

// The server sends the 50 latest imports.
const LIMIT = 50;

type Outcome = { label: string; icon: LucideIcon; tone: string };
const OUTCOME: Record<string, Outcome> = {
  completed: { label: "Terminé", icon: CircleCheck, tone: "text-success" },
  running: { label: "En cours", icon: Loader2, tone: "text-accent" },
  cancelled: { label: "Arrêté", icon: CircleSlash, tone: "text-text-secondary" },
};
const INCOMPLETE: Outcome = { label: "Incomplet", icon: TriangleAlert, tone: "text-warning" };

const outcomeOf = (i: PastImport) => OUTCOME[i.status ?? ""] ?? INCOMPLETE;
const unfinished = (i: PastImport) => i.status !== "completed" && i.status !== "running";
// Stored in UTC without a suffix.
const at = (iso: string) => new Date(`${iso}Z`);
const took = (i: PastImport) => (i.ended_at ? Math.max(1, (at(i.ended_at).getTime() - at(i.started_at).getTime()) / 1000) : null);
const hour = (iso: string) => at(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const nameOf = (i: PastImport) => i.volume_name ?? "Support inconnu";

export function Logs() {
  const { data: imports = [], isSuccess } = useImportHistory();
  const { data: cards = [] } = useCards();
  const [live, setLive] = useState(false);
  const [onlyUnfinished, setOnlyUnfinished] = useState(false);

  const open = imports.filter(unfinished);
  const empty = isSuccess && imports.length === 0;
  const shown = onlyUnfinished ? open : imports;
  const days = groupByDay(shown.map((i) => ({ ...i, size_bytes: i.total_bytes ?? 0 })), (i) => dayKey(at(i.started_at)));
  const last = imports[0];

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<JournalArt last={imports.slice(0, 4)} />}
        title="Historique"
        actions={
          <Link to="/cards" className={buttonClass("primary")}>
            <HardDrive size={15} /> {empty ? "Voir les supports" : "Importer"}
          </Link>
        }
        aside={
          last ? (
            <LastImport last={last} />
          ) : empty ? (
            <>
              <h2 className="font-semibold">{cards.length > 0 ? "Prêts à importer" : "Aucun support branché"}</h2>
              {cards.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {cards.map((c) => (
                    <li key={c.volume_uuid}>
                      <Link to={`/cards/${c.volume_uuid}`} className="flex min-w-0 items-center gap-3 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2 transition-colors hover:border-accent">
                        <HardDrive size={16} className="shrink-0 text-accent" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{c.volume_name ?? "Support"}</span>
                          <span className="block text-xs text-text-secondary">{c.size_bytes ? formatBytes(c.size_bytes) : "Voir le contenu"}</span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-text-secondary">Branche une carte, une clé ou un SSD pour faire ton premier import.</p>
              )}
            </>
          ) : undefined
        }
      >
        {empty
          ? "Aucun import pour l'instant. Chacun s'inscrira ici, avec son résultat."
          : isSuccess
            ? imports.length >= LIMIT
              ? `Tes ${LIMIT} derniers imports, du plus récent au plus ancien.`
              : `${plural(imports.length, "import")}, du plus récent au plus ancien.`
            : "Tes imports et leur résultat."}
      </Showcase>

      {open.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={!onlyUnfinished} onClick={() => setOnlyUnfinished(false)}>
            Tout <span className="font-mono text-text-secondary">{imports.length}</span>
          </Chip>
          <Chip on={onlyUnfinished} onClick={() => setOnlyUnfinished(true)}>
            Non terminés <span className="font-mono text-text-secondary">{open.length}</span>
          </Chip>
        </div>
      )}

      {days.map((d) => (
        <section key={d.key} className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 className="font-semibold">{d.label}</h2>
            <span className="text-sm text-text-secondary">{plural(d.items.length, "import")}</span>
          </div>
          <Card className="py-1">
            <ul className="flex flex-col divide-y divide-border-subtle">
              {d.items.map((i) => <ImportLine key={i.id} item={i} />)}
            </ul>
          </Card>
        </section>
      ))}

      <div className="flex flex-col gap-3">
        <button onClick={() => setLive((v) => !v)} aria-expanded={live} className="min-h-6 w-fit text-left text-sm text-accent hover:underline">
          {live ? "Voir moins" : "Voir plus : journal technique en direct"}
        </button>
        {live && <LiveEvents />}
      </div>
    </div>
  );
}

function ImportLine({ item: i }: { item: PastImport }) {
  const o = outcomeOf(i);
  const seconds = took(i);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
      <span className="font-mono text-xs text-text-muted">{hour(i.started_at)}</span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate" title={nameOf(i)}>{nameOf(i)}</span>
        <span className="block text-xs text-text-secondary">
          {plural(i.total_files ?? 0, "fichier")} · {formatBytes(i.total_bytes ?? 0)}
          {seconds != null && ` · durée ${formatDuration(seconds)}`}
        </span>
      </span>
      <Result outcome={o} spin={i.status === "running"} />
    </li>
  );
}

function Result({ outcome: o, spin }: { outcome: Outcome; spin: boolean }) {
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-sm ${o.tone}`}>
      <o.icon size={15} className={spin ? "animate-spin" : ""} /> {o.label}
    </span>
  );
}

function LastImport({ last }: { last: PastImport }) {
  const { data: runs = [] } = useImportRuns();
  const run = last.status === "running" ? runs.find((r) => r.status === "running") : undefined;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="font-semibold">{last.status === "running" ? "Import en cours" : "Dernier import"}</h2>
        <Result outcome={outcomeOf(last)} spin={last.status === "running"} />
      </div>
      <div className="min-w-0 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2">
        <p className="truncate text-sm font-semibold" title={nameOf(last)}>{nameOf(last)}</p>
        <p className="text-xs text-text-secondary">
          {at(last.started_at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} à {hour(last.started_at)} · {plural(last.total_files ?? 0, "fichier")} · {formatBytes(last.total_bytes ?? 0)}
        </p>
      </div>
      {run && (
        <Link to={`/cards/${run.volume_uuid}`} className="flex flex-col gap-1.5 text-xs text-text-secondary hover:text-accent">
          <ProgressBar label="Import" value={run.progress.bytes_done} total={run.progress.bytes_total} />
          {run.progress.total ? `${run.progress.done}/${run.progress.total} fichiers` : "Préparation"}. Voir le suivi
        </Link>
      )}
      {unfinished(last) && (
        <p className="text-sm text-text-secondary">Pour le finir, rebranche ce support et relance l'import : les fichiers déjà copiés sont sautés.</p>
      )}
    </>
  );
}

const LINE_FILL: Record<string, string> = { completed: "fill-success", running: "fill-accent", cancelled: "fill-text-muted" };

/** A logbook whose lines are the latest imports, each with the light of its result. */
function JournalArt({ last }: { last: PastImport[] }) {
  const off = last.length === 0;
  return (
    <>
      <ellipse cx="70" cy="103" rx="42" ry="4" className="fill-black/50" />
      <rect x="34" y="8" width="72" height="90" rx="7" className={off ? "breathe fill-bg-elevated stroke-text-muted" : "fill-bg-elevated stroke-accent"} strokeWidth="2" strokeDasharray={off ? "5 5" : undefined} />
      {[24, 44, 64, 84].map((y, i) => (
        <g key={y}>
          <path d={`M28 ${y}h12`} className={off ? "stroke-text-muted" : "stroke-accent"} strokeWidth="3" strokeLinecap="round" />
          <circle cx="53" cy={y} r="4" className={last[i] ? (LINE_FILL[last[i].status ?? ""] ?? "fill-warning") : "fill-bg-hover"} />
          <rect x="63" y={y - 2.5} width={[34, 26, 31, 20][i]} height="5" rx="2.5" className="fill-bg-hover" />
        </g>
      ))}
    </>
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
