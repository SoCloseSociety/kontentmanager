import { Link } from "react-router-dom";

import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Input";
import { useUpdateProject } from "@/hooks/queries/useProjects";
import type { Client, Project } from "@/lib/api-types";
import { plural } from "@/lib/format";

/** Projects without a client, each one gesture away from being filed. */
export function LooseProjects({ projects, clients }: { projects: Project[]; clients: Client[] }) {
  const update = useUpdateProject();
  return (
    <section className="flex flex-col gap-3">
      <div>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="font-semibold">Sans client</h2>
          <span className="text-sm text-text-secondary">{plural(projects.length, "projet")}</span>
        </div>
        <p className="text-sm text-text-secondary">
          {clients.length === 0
            ? "Ajoute un client pour y ranger ces projets. Ils peuvent aussi rester comme ça."
            : "Le choix vaut pour les prochains imports. Les fichiers déjà copiés restent dans leur dossier actuel."}
        </p>
      </div>
      <Card className="py-1">
        <ul className="flex flex-col divide-y divide-border-subtle">
          {projects.map((p) => (
            <li key={p.id} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
              <Link to={`/projects/${p.id}`} title={p.name} className="flex min-w-0 flex-1 basis-44 items-center gap-2 text-sm hover:text-accent">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" style={{ backgroundColor: p.color_hex ?? undefined }} />
                <span className="min-w-0 truncate">{p.name}</span>
              </Link>
              {clients.length > 0 && (
                <Select
                  aria-label={`Client de ${p.name}`}
                  value=""
                  disabled={update.isPending}
                  onChange={(e) => update.mutate({ id: p.id, client_id: e.target.value })}
                  className="w-44"
                >
                  <option value="" disabled>Ranger chez...</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
