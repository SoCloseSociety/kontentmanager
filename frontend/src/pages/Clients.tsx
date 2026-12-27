import { Boxes, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHead } from "@/components/ui/PageHead";
import { useClients, useCreateClient } from "@/hooks/queries/useClients";
import { useProjectStats } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { formatBytes, plural } from "@/lib/format";

export function Clients() {
  const { data: clients = [], isSuccess } = useClients();
  const { data: projects = [] } = useProjects(true);
  const { data: stats = [] } = useProjectStats();
  const createClient = useCreateClient();
  const [name, setName] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || createClient.isPending) return;
    createClient.mutate(name.trim(), { onSuccess: () => setName("") });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Clients">Facultatif : regroupe les projets d'un même client, dans l'app et dans les dossiers.</PageHead>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <Input aria-label="Nouveau client" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du client" className="max-w-md flex-1 basis-52" />
        <Button type="submit" disabled={!name.trim() || createClient.isPending}>
          <Plus size={16} /> Ajouter
        </Button>
      </form>
      {isSuccess && clients.length === 0 ? (
        <EmptyState icon={Boxes} title="Aucun client" hint="Un projet peut très bien exister sans client." />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-4">
          {clients.map((c) => {
            const own = projects.filter((p) => p.client_id === c.id);
            const bytes = stats.filter((s) => own.some((p) => p.id === s.project_id)).reduce((n, s) => n + s.bytes, 0);
            return (
              <Card key={c.id} className="flex flex-col gap-3">
                <div>
                  <h2 className="font-semibold [overflow-wrap:anywhere]">{c.name}</h2>
                  <p className="text-sm text-text-secondary">
                    {own.length === 0 ? "Aucun projet" : `${plural(own.length, "projet")} · ${formatBytes(bytes)}`}
                  </p>
                </div>
                {own.length > 0 && (
                  <ul className="flex flex-col gap-0.5">
                    {own.map((p) => (
                      <li key={p.id}>
                        <Link to={`/projects/${p.id}`} className="-mx-2 flex min-w-0 items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm hover:bg-bg-hover">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" style={{ backgroundColor: p.color_hex ?? undefined }} />
                          <span className="min-w-0 truncate">{p.name}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
