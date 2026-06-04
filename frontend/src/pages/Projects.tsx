import { Plus, Trash2, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { ProjectCreateInline } from "@/components/projects/ProjectCreateInline";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  useProjects,
  useRestoreProject,
  useSoftDeleteProject,
} from "@/hooks/queries/useProjects";

export function Projects() {
  const { data: all = [] } = useProjects(true);
  const softDelete = useSoftDeleteProject();
  const restore = useRestoreProject();
  const [params] = useSearchParams();
  // The command palette ("Nouveau projet") links here with ?new=1 to open the form directly.
  const [showNew, setShowNew] = useState(params.get("new") === "1");

  const active = all.filter((p) => p.status === "active");
  const archived = all.filter((p) => p.status === "archived");
  const deleted = all.filter((p) => p.status === "deleted");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold">Projets</h1>
          <p className="text-sm text-text-secondary">
            Crée, archive, fusionne. Soft delete pendant 30 jours avant purge.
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
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block h-3 w-3 rounded-full"
                    style={{ backgroundColor: p.color_hex ?? "#8B5CF6" }}
                  />
                  <h3 className="font-display text-lg font-semibold">{p.name}</h3>
                </div>
                <Badge tone="violet">{p.slug}</Badge>
              </div>
              {p.description && (
                <p className="mt-1 text-sm text-text-secondary">{p.description}</p>
              )}
              <div className="mt-4 flex items-center justify-between gap-2">
                <Link to={`/projects/${p.id}`}>
                  <Button variant="secondary">Ouvrir</Button>
                </Link>
                <Button variant="ghost" onClick={() => softDelete.mutate(p.id)}>
                  <Trash2 size={14} /> Archiver
                </Button>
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
          <div className="flex flex-wrap gap-2">
            {archived.map((p) => (
              <Badge key={p.id} tone="default">{p.name}</Badge>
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
              <Card key={p.id} className="flex items-center justify-between py-2">
                <span className="text-sm">{p.name}</span>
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
