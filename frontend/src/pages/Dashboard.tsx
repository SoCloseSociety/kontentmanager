import { ArrowRight, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";

import { OffloadScene, type Station } from "@/components/home/OffloadScene";
import { ProjectCover } from "@/components/projects/ProjectCover";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DiskIcon } from "@/components/ui/DiskIcon";
import { Gauge } from "@/components/ui/Gauge";
import { useCards } from "@/hooks/queries/useCards";
import { useDestinations, useImportRuns } from "@/hooks/queries/useIngest";
import { useLibraryStats, useProjectStats } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { useBackupRuns, useProtection } from "@/hooks/queries/useProtection";
import { useMissingTools } from "@/hooks/queries/useSettings";
import { formatBytes, plural } from "@/lib/format";
import { nextTasks, type Task } from "@/lib/journey";

const TODO_SHOWN = 5;

export function Dashboard() {
  const cards = useCards();
  const { data: runs = [] } = useImportRuns();
  const { data: backups = [] } = useBackupRuns();
  const projects = useProjects();
  const stats = useProjectStats();
  const { data: library } = useLibraryStats();
  const { data: protection } = useProtection();
  const { data: destinations = [] } = useDestinations();
  const missingTools = useMissingTools();

  const connected = cards.data ?? [];
  const active = (projects.data ?? []).filter((p) => p.status === "active");
  // Before the first answers, "nothing to do" and "create a project" would both be guesses.
  const ready = cards.isSuccess && projects.isSuccess && stats.isSuccess && !!protection;
  const tasks = ready
    ? nextTasks({
        cards: connected,
        runs,
        projects: active,
        stats: stats.data,
        protection,
        destinations,
        missingTools,
        now: Date.now(),
      })
    : [];
  const [next, ...others] = tasks;

  const importing = runs.find((r) => r.status === "running");
  const securing = backups.find((r) => r.status === "running");
  const percent = (done: number, total: number) => (total ? Math.min(100, (done / total) * 100) : 0);
  const internal = destinations[0];
  const used = internal?.total_bytes ? 100 - percent(internal.free_bytes ?? 0, internal.total_bytes) : 0;
  const files = library?.count ?? 0;
  const share = protection?.total ? Math.floor(percent(protection.protected, protection.total)) : 0;

  const cardStation: Station =
    connected.length === 0
      ? { title: "Branche un support", detail: "Carte SD, clé USB ou SSD", to: "/cards", state: "off", level: 0 }
      : {
          title: connected.length === 1 ? (connected[0].volume_name ?? "Support") : plural(connected.length, "support"),
          detail: connected.length === 1 ? formatBytes(connected[0].size_bytes) : connected.map((c) => c.volume_name ?? "?").join(", "),
          to: connected.length === 1 ? `/cards/${connected[0].volume_uuid}` : "/cards",
          state: "on",
          level: 100,
        };
  const libraryStation: Station = {
    title: files > 0 ? plural(files, "fichier") : "Vide pour l'instant",
    detail: files > 0 ? formatBytes(library?.total_bytes) : "Tes imports arrivent ici",
    to: "/library",
    state: files > 0 ? "on" : "off",
    level: used,
  };
  const backupStation: Station =
    files === 0
      ? { title: "Rien à protéger", detail: "Sur un autre disque", to: "/projects", state: "off", level: 0 }
      : {
          title: share === 100 ? "Tout est en double" : `${share} % en double`,
          detail: share === 100 ? "Rien n'est perdu si un disque lâche" : `${plural((protection?.total ?? 0) - (protection?.protected ?? 0), "fichier")} en un exemplaire`,
          to: others.concat(next ?? []).find((t) => t.id === "protect")?.to ?? "/projects",
          state: share === 100 ? "ok" : "warn",
          level: share,
        };

  const recent = active
    .map((p) => ({ project: p, stats: stats.data?.find((x) => x.project_id === p.id) }))
    .slice(0, 4);

  return (
    <div className="flex flex-col gap-4">
      <section className="vitrine overflow-hidden rounded-[14px] border border-border-subtle">
        <h1 className="sr-only">Accueil</h1>
        <div className="p-3 sm:p-6">
          <OffloadScene
            card={cardStation}
            library={libraryStation}
            backup={backupStation}
            copying={importing ? percent(importing.progress.bytes_done, importing.progress.bytes_total) : null}
            securing={securing ? percent(securing.bytes_done, securing.bytes_total) : null}
          />
        </div>
        <div className="flex min-h-[76px] flex-wrap items-center gap-3 border-t border-border-subtle bg-bg-deep/80 px-4 py-3 sm:px-6">
          {next ? (
            <>
              <div className="min-w-0 flex-1 basis-60">
                <div className="font-semibold [overflow-wrap:anywhere]">{next.title}</div>
                <div className="text-sm text-text-secondary">{next.detail}</div>
              </div>
              <Link to={next.to} className={buttonClass("primary")}>
                {next.action} <ArrowRight size={15} />
              </Link>
            </>
          ) : (
            ready ? (
              <div className="flex items-center gap-2.5">
                <CircleCheck size={19} className="shrink-0 text-success" />
                <div>
                  <div className="font-semibold">Tout est en ordre</div>
                  <div className="text-sm text-text-secondary">Branche un support pour commencer un import.</div>
                </div>
              </div>
            ) : (
              <div className="h-10 w-64 max-w-full animate-pulse rounded-[10px] bg-bg-surface" aria-busy="true" />
            )
          )}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">Ensuite</h2>
          {!ready ? (
            <div className="h-24 animate-pulse rounded-[10px] bg-bg-surface" aria-busy="true" />
          ) : others.length === 0 ? (
            <p className="text-sm text-text-secondary">Rien d'autre à faire.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {others.slice(0, TODO_SHOWN).map((t) => (
                <TaskRow key={t.id} task={t} />
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">Disques</h2>
          <ul className="flex flex-col gap-3">
            {destinations.map((d) => (
              <li key={d.path} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2 text-sm">
                  <DiskIcon kind={d.kind} />
                  <span className="min-w-0 flex-1 truncate">{d.kind === "internal" ? "Ce Mac" : d.label}</span>
                  <span className="shrink-0 font-mono text-xs text-text-secondary">
                    {d.writable ? `${formatBytes(d.free_bytes)} libres` : "Lecture seule"}
                  </span>
                </div>
                {d.writable && <Gauge free={d.free_bytes} total={d.total_bytes} />}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {recent.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Projets récents</h2>
            <Link to="/projects" className="text-sm text-text-secondary hover:text-accent">
              Tous les projets
            </Link>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-4">
            {recent.map(({ project, stats: s }) => (
              <Link
                key={project.id}
                to={`/projects/${project.id}`}
                className="min-w-0 overflow-hidden rounded-[14px] border border-border-subtle bg-bg-deep transition-colors hover:border-accent"
              >
                <ProjectCover covers={s?.covers ?? []} color={project.color_hex} />
                <div className="p-3">
                  <div className="truncate font-semibold">{project.name}</div>
                  <div className="text-sm text-text-secondary">
                    {s ? `${plural(s.files, "fichier")} · ${formatBytes(s.bytes)}` : "Vide"}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function TaskRow({ task }: { task: Task }) {
  const Icon = task.tone === "warning" ? TriangleAlert : Info;
  return (
    <li>
      <Link to={task.to} className="group -mx-2 flex items-start gap-3 rounded-[10px] px-2 py-2 hover:bg-bg-hover">
        <Icon size={17} className={`mt-0.5 shrink-0 ${task.tone === "warning" ? "text-warning" : "text-text-muted"}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium [overflow-wrap:anywhere]">{task.title}</span>
          <span className="block text-sm text-text-secondary">{task.detail}</span>
        </span>
        <span className="mt-0.5 hidden shrink-0 text-sm text-text-secondary group-hover:text-accent sm:block">{task.action}</span>
      </Link>
    </li>
  );
}
