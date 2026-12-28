import { FolderMinus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Card } from "@/components/ui/Card";
import { useUpdateProject } from "@/hooks/queries/useProjects";
import type { Client, Project } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";

const SHOWN = 5;

export function ClientCard({ client: c, projects, bytes }: { client: Client; projects: Project[]; bytes: number }) {
  const update = useUpdateProject();
  const [all, setAll] = useState(false);
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h3 className="font-semibold [overflow-wrap:anywhere]">{c.name}</h3>
        <p className="text-sm text-text-secondary">
          {projects.length === 0 ? "Aucun projet" : `${plural(projects.length, "projet")} · ${formatBytes(bytes)}`}
        </p>
      </div>
      {projects.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {(all ? projects : projects.slice(0, SHOWN)).map((p) => (
            <li key={p.id} className="-mx-2 flex min-w-0 items-center rounded-[10px] hover:bg-bg-hover">
              <Link to={`/projects/${p.id}`} title={p.name} className="flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" style={{ backgroundColor: p.color_hex ?? undefined }} />
                <span className="min-w-0 truncate">{p.name}</span>
              </Link>
              <button
                onClick={() => update.mutate({ id: p.id, client_id: null })}
                disabled={update.isPending}
                aria-label={`Retirer ${p.name} de ce client`}
                title="Retirer de ce client (le projet reste)"
                className="shrink-0 rounded-[10px] p-2 text-text-muted hover:text-accent disabled:opacity-45"
              >
                <FolderMinus size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {projects.length > SHOWN && (
        <button onClick={() => setAll(!all)} aria-expanded={all} className="min-h-6 w-fit text-xs text-text-secondary underline-offset-2 hover:text-accent hover:underline">
          {all ? "Voir moins" : `Voir plus (${projects.length - SHOWN})`}
        </button>
      )}
    </Card>
  );
}
