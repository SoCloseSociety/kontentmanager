import { Archive, ArchiveRestore, Plus, Trash2, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ProjectCreateInline } from "@/components/projects/ProjectCreateInline";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  useProjects,
  useRestoreProject,
  useSoftDeleteProject,
  useUpdateProject,
} from "@/hooks/queries/useProjects";
import { toast } from "@/lib/toast";

export function Projects() {
  const { data: all = [] } = useProjects(true, true);
  const update = useUpdateProject();
  const softDelete = useSoftDeleteProject();
  const restore = useRestoreProject();
  const [params, setParams] = useSearchParams();
  // The command palette ("Nouveau projet") links here with ?new=1 to open the form directly.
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
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h1 className="font-display text-2xl font-semibold">Projets</h1>
          <p className="text-sm text-text-secondary">
            Un projet supprimé reste 30 jours dans la corbeille. Ses fichiers ne sont jamais effacés du disque.
          </p>
        </div>
        <Button onClick={() => setShowNew((v) => !v)}>
          <Plus size={16} /> Nouveau projet
        </Button>
      </header>

      {showNew && (
        <ProjectCreateInline onCreated={() => setShowNew(false)} onCancel={() => setShowNew(false)} />
      )}

      <section>
        <h2 className="mb-2 font-display text-sm uppercase tracking-wider text-text-muted">
          Actifs ({active.length})
        </h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {active.map((p) => (
            <Card key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-full"
                    style={{ backgroundColor: p.color_hex ?? "#8B5CF6" }}
                  />
                  <h3 className="min-w-0 font-display text-lg font-semibold [overflow-wrap:anywhere]">{p.name}</h3>
                </div>
                <Badge tone="violet" className="max-w-full [overflow-wrap:anywhere]">{p.slug}</Badge>
              </div>
              {p.description && (
                <p className="mt-1 text-sm text-text-secondary [overflow-wrap:anywhere]">{p.description}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <Link to={`/projects/${p.id}`}>
                  <Button variant="secondary">Ouvrir</Button>
                </Link>
                <div className="flex gap-1">
                  <Button variant="ghost" onClick={() => update.mutate({ id: p.id, status: "archived" })}>
                    <Archive size={14} /> Archiver
                  </Button>
                  <Button
                    variant="ghost"
                    title="Mettre à la corbeille"
                    aria-label={`Mettre ${p.name} à la corbeille`}
                    onClick={() =>
                      softDelete.mutate(p.id, { onSuccess: () => toast.info(`${p.name} est dans la corbeille`) })
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {archived.length > 0 && (
        <section>
          <h2 className="mb-2 font-display text-sm uppercase tracking-wider text-text-muted">
            Archivés ({archived.length})
          </h2>
          <div className="flex flex-col gap-2">
            {archived.map((p) => (
              <Card key={p.id} className="flex items-center justify-between gap-3 py-2">
                <Link to={`/projects/${p.id}`} className="min-w-0 truncate text-sm hover:text-cyan-glow">
                  {p.name}
                </Link>
                <Button variant="ghost" onClick={() => update.mutate({ id: p.id, status: "active" })}>
                  <ArchiveRestore size={14} /> Réactiver
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      {deleted.length > 0 && (
        <section>
          <h2 className="mb-2 font-display text-sm uppercase tracking-wider text-text-muted">
            Corbeille ({deleted.length})
          </h2>
          <div className="flex flex-col gap-2">
            {deleted.map((p) => (
              <Card key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm">{p.name}</span>
                <Button variant="ghost" onClick={() => restore.mutate(p.id)}>
                  <Undo2 size={14} /> Restaurer
                </Button>
              </Card>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
