import { Archive, ArchiveRestore, ChevronRight, Plus, ShieldCheck, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { SavePath } from "@/components/cards/SavePath";
import { FolderArt } from "@/components/projects/ProjectArt";
import { ProjectCover } from "@/components/projects/ProjectCover";
import { ProjectCreateInline } from "@/components/projects/ProjectCreateInline";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Showcase } from "@/components/ui/Showcase";
import { useClients } from "@/hooks/queries/useClients";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useProjectStats } from "@/hooks/queries/useLibrary";
import { useProjects, useRestoreProject, useSoftDeleteProject, useUpdateProject } from "@/hooks/queries/useProjects";
import type { Project, ProjectStats } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";
import { savePath } from "@/lib/save-path";
import { toast } from "@/lib/toast";

const EXPOSED_SHOWN = 3;

export function Projects() {
  const { data: all = [], isSuccess } = useProjects(true, true);
  const { data: stats = [], isSuccess: counted } = useProjectStats();
  const { data: destinations = [] } = useDestinations(null);
  const { data: clients = [] } = useClients();
  const update = useUpdateProject();
  const softDelete = useSoftDeleteProject();
  const restore = useRestoreProject();
  const [params, setParams] = useSearchParams();
  // The home page and the palette link here with ?new=1 to open the form directly.
  const [showNew, setShowNew] = useState(false);
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setShowNew(true);
    setParams({}, { replace: true });
  }, [params, setParams]);

  const active = all.filter((p) => p.status === "active");
  const archived = all.filter((p) => p.status === "archived");
  const deleted = all.filter((p) => p.status === "deleted");

  const empty = isSuccess && active.length === 0;
  const mine = stats.filter((s) => active.some((p) => p.id === s.project_id));
  const files = mine.reduce((n, s) => n + s.files, 0);
  const exposed = mine
    .filter((s) => s.protected < s.files)
    .sort((a, b) => b.files - b.protected - (a.files - a.protected));
  const home = destinations[0];

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<FolderArt off={empty} />}
        title="Projets"
        actions={
          // Without any project the form is already open below.
          !empty && (
            <Button variant={showNew ? "secondary" : "primary"} aria-expanded={showNew} onClick={() => setShowNew((v) => !v)}>
              {showNew ? "Fermer" : <><Plus size={16} /> Nouveau projet</>}
            </Button>
          )
        }
        aside={
          files > 0 ? (
            exposed.length > 0 ? (
              <>
                <div>
                  <h2 className="font-semibold">À mettre à l'abri</h2>
                  <p className="text-sm text-text-secondary">Ces fichiers n'existent qu'en un seul exemplaire.</p>
                </div>
                <ul className="flex flex-col gap-2">
                  {exposed.slice(0, EXPOSED_SHOWN).map((s) => (
                    <li key={s.project_id}>
                      <Link
                        to={`/projects/${s.project_id}`}
                        className="flex min-w-0 items-center gap-3 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2 transition-colors hover:border-accent"
                      >
                        <TriangleAlert size={16} className="shrink-0 text-warning" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{active.find((p) => p.id === s.project_id)?.name}</span>
                          <span className="block text-xs text-text-secondary">
                            {s.protected === 0 ? plural(s.files, "fichier") : `${s.files - s.protected} sur ${plural(s.files, "fichier")}`}
                          </span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-text-muted" />
                      </Link>
                    </li>
                  ))}
                </ul>
                {exposed.length > EXPOSED_SHOWN && (
                  <p className="text-xs text-text-secondary">Et {plural(exposed.length - EXPOSED_SHOWN, "autre")}, signalés plus bas.</p>
                )}
              </>
            ) : (
              <div className="flex items-start gap-3">
                <ShieldCheck size={20} className="mt-0.5 shrink-0 text-success" />
                <div className="min-w-0">
                  <h2 className="font-semibold">Tout est en double</h2>
                  <p className="text-sm text-text-secondary">Chaque fichier a une copie sur un autre disque.</p>
                </div>
              </div>
            )
          ) : (
            counted &&
            home && (
              <>
                <div>
                  <h2 className="font-semibold">Où iront tes fichiers</h2>
                  <p className="text-sm text-text-secondary">Chaque projet devient un vrai dossier, rangé par jour et par appareil.</p>
                </div>
                <SavePath disk={home} parts={savePath({ client: null, project: null, days: [] })} adding={0} warning={null} />
              </>
            )
          )
        }
      >
        {empty
          ? "Un mariage, un clip, un voyage : donne un nom à ton premier projet."
          : isSuccess && counted
            ? [plural(active.length, "projet"), files > 0 && plural(files, "fichier"), files > 0 && formatBytes(mine.reduce((n, s) => n + s.bytes, 0))].filter(Boolean).join(" · ")
            : "Un projet range tes imports par jour et par appareil."}
      </Showcase>

      {(showNew || empty) && (
        <ProjectCreateInline onCreated={() => setShowNew(false)} onCancel={empty ? undefined : () => setShowNew(false)} />
      )}

      {active.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-4">
          {active.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              client={clients.find((c) => c.id === p.client_id)?.name}
              stats={stats.find((s) => s.project_id === p.id)}
              onArchive={() => update.mutate({ id: p.id, status: "archived" })}
              onTrash={() => softDelete.mutate(p.id, { onSuccess: () => toast.info(`${p.name} est dans la corbeille`) })}
            />
          ))}
        </div>
      )}

      {archived.length > 0 && (
        <Shelf title={`Archivés (${archived.length})`}>
          {archived.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
              <Link to={`/projects/${p.id}`} className="min-w-0 truncate text-sm hover:text-accent">
                {p.name}
              </Link>
              <Button variant="ghost" onClick={() => update.mutate({ id: p.id, status: "active" })}>
                <ArchiveRestore size={14} /> Réactiver
              </Button>
            </li>
          ))}
        </Shelf>
      )}

      {deleted.length > 0 && (
        <Shelf
          title={`Corbeille (${deleted.length})`}
          hint="Vidée après 30 jours. Les fichiers ne sont jamais effacés du disque."
        >
          {deleted.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate text-sm">{p.name}</span>
              <Button variant="ghost" onClick={() => restore.mutate(p.id)}>
                <Undo2 size={14} /> Restaurer
              </Button>
            </li>
          ))}
        </Shelf>
      )}
    </div>
  );
}

function Shelf({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="font-semibold">{title}</h2>
      {hint && <p className="text-sm text-text-secondary">{hint}</p>}
      <ul className="mt-2 flex flex-col divide-y divide-border-subtle">{children}</ul>
    </Card>
  );
}

type CardProps = {
  project: Project;
  client?: string;
  stats?: ProjectStats;
  onArchive: () => void;
  onTrash: () => void;
};

function ProjectCard({ project: p, client, stats, onArchive, onTrash }: CardProps) {
  const safe = !!stats && stats.protected === stats.files;
  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-[14px] border border-border-subtle bg-bg-deep transition-colors focus-within:border-accent hover:border-accent">
      <Link to={`/projects/${p.id}`} className="flex flex-1 flex-col">
        <ProjectCover covers={stats?.covers ?? []} color={p.color_hex} className="h-36" />
        <div className="flex flex-1 flex-col gap-1 p-4 pb-2">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{p.name}</h3>
          <p className="text-sm text-text-secondary [overflow-wrap:anywhere]">
            {client ? `${client} · ` : ""}
            {stats ? `${plural(stats.files, "fichier")} · ${formatBytes(stats.bytes)}` : "Prêt à recevoir un import"}
          </p>
          {p.description && <p className="line-clamp-2 text-sm text-text-muted [overflow-wrap:anywhere]">{p.description}</p>}
        </div>
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-1 px-4 pb-3">
        <span className={`flex min-w-0 items-center gap-1.5 text-xs ${safe ? "text-success" : stats ? "text-warning" : "text-text-muted"}`}>
          {stats && (safe ? <ShieldCheck size={14} className="shrink-0" /> : <TriangleAlert size={14} className="shrink-0" />)}
          {!stats ? "Aucun fichier" : safe ? "En double" : stats.protected === 0 ? "Un seul exemplaire" : `${stats.protected} sur ${stats.files} en double`}
        </span>
        <span className="flex">
          <Button variant="ghost" className="px-2" title="Archiver" aria-label={`Archiver ${p.name}`} onClick={onArchive}>
            <Archive size={15} />
          </Button>
          <Button variant="ghost" className="px-2" title="Mettre à la corbeille" aria-label={`Mettre ${p.name} à la corbeille`} onClick={onTrash}>
            <Trash2 size={15} />
          </Button>
        </span>
      </div>
    </article>
  );
}
