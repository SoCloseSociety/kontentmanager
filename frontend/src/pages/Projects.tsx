import { Archive, ArchiveRestore, FolderPlus, Plus, ShieldCheck, Trash2, TriangleAlert, Undo2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ProjectCover } from "@/components/projects/ProjectCover";
import { ProjectCreateInline } from "@/components/projects/ProjectCreateInline";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHead } from "@/components/ui/PageHead";
import { useClients } from "@/hooks/queries/useClients";
import { useProjectStats } from "@/hooks/queries/useLibrary";
import { useProjects, useRestoreProject, useSoftDeleteProject, useUpdateProject } from "@/hooks/queries/useProjects";
import type { Project, ProjectStats } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";
import { toast } from "@/lib/toast";

export function Projects() {
  const { data: all = [], isSuccess } = useProjects(true, true);
  const { data: stats = [] } = useProjectStats();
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

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        title="Projets"
        action={
          <Button variant={showNew ? "secondary" : "primary"} onClick={() => setShowNew((v) => !v)}>
            <Plus size={16} /> Nouveau projet
          </Button>
        }
      >
        Chaque import se range dans un projet, par date et par appareil.
      </PageHead>

      {showNew && <ProjectCreateInline onCreated={() => setShowNew(false)} onCancel={() => setShowNew(false)} />}

      {isSuccess && active.length === 0 && !showNew ? (
        <EmptyState
          icon={FolderPlus}
          title="Aucun projet actif"
          hint="Un mariage, un clip, un voyage : crée un projet, puis importe tes supports dedans."
          action={
            <Button onClick={() => setShowNew(true)}>
              <Plus size={16} /> Créer un projet
            </Button>
          }
        />
      ) : (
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
            {stats ? `${plural(stats.files, "fichier")} · ${formatBytes(stats.bytes)}` : "Vide"}
          </p>
          {p.description && <p className="line-clamp-2 text-sm text-text-muted [overflow-wrap:anywhere]">{p.description}</p>}
        </div>
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-1 px-4 pb-3">
        <span className={`flex min-w-0 items-center gap-1.5 text-xs ${safe ? "text-success" : stats ? "text-warning" : "text-text-muted"}`}>
          {stats && (safe ? <ShieldCheck size={14} className="shrink-0" /> : <TriangleAlert size={14} className="shrink-0" />)}
          {!stats ? "" : safe ? "En double" : stats.protected === 0 ? "Un seul exemplaire" : `${stats.protected} sur ${stats.files} en double`}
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
