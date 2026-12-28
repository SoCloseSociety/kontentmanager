import { Plus, Search } from "lucide-react";
import { useState } from "react";

import { SavePath } from "@/components/cards/SavePath";
import { ClientArt } from "@/components/clients/ClientArt";
import { ClientCard } from "@/components/clients/ClientCard";
import { LooseProjects } from "@/components/clients/LooseProjects";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Showcase } from "@/components/ui/Showcase";
import { useClients, useCreateClient } from "@/hooks/queries/useClients";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useProjectStats } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { plural } from "@/lib/format";
import { savePath } from "@/lib/save-path";

const SEARCH_FROM = 7;

export function Clients() {
  const { data: clients = [], isSuccess } = useClients();
  const { data: projects = [] } = useProjects(true);
  const { data: stats = [] } = useProjectStats();
  const { data: destinations = [] } = useDestinations(null);
  const createClient = useCreateClient();
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");

  const home = destinations[0];
  const loose = projects.filter((p) => !p.client_id);
  const filed = projects.length - loose.length;
  const needle = search.trim().toLocaleLowerCase("fr");
  const shown = clients.filter((c) => c.name.toLocaleLowerCase("fr").includes(needle));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || createClient.isPending) return;
    createClient.mutate(name.trim(), { onSuccess: () => setName("") });
  };

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<ClientArt clients={clients.length} filed={filed} />}
        title="Clients"
        actions={
          <form onSubmit={submit} className="flex w-full flex-wrap items-center gap-2">
            <Input aria-label="Nouveau client" maxLength={128} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du client" className="w-auto max-w-md flex-1 basis-40" />
            <Button type="submit" disabled={!name.trim() || createClient.isPending}>
              <Plus size={16} /> Ajouter
            </Button>
          </form>
        }
        aside={
          home && (
            <>
              <div>
                <h2 className="font-semibold">Un dossier par client</h2>
                <p className="text-sm text-text-secondary">Les imports de ses projets se rangent dedans, sur le disque choisi.</p>
              </div>
              <SavePath disk={home} parts={savePath({ client: name.trim() || null, project: null, days: [] })} adding={0} warning={null} />
            </>
          )
        }
      >
        {isSuccess && clients.length > 0
          ? `${plural(clients.length, "client")} · ${plural(filed, "projet")} rangé${filed > 1 ? "s" : ""}`
          : "Facultatif : regroupe les projets d'un même client."}
      </Showcase>

      {clients.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="font-semibold">Tes clients</h2>
            {clients.length >= SEARCH_FROM && (
              <label className="relative min-w-0 max-w-sm flex-1 basis-52">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <Input placeholder="Nom du client" aria-label="Rechercher un client" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
              </label>
            )}
          </div>
          {shown.length === 0 && <p className="text-sm text-text-secondary">Aucun client ne porte ce nom.</p>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] items-start gap-4">
            {shown.map((c) => {
              const own = projects.filter((p) => p.client_id === c.id);
              const bytes = stats.filter((s) => own.some((p) => p.id === s.project_id)).reduce((n, s) => n + s.bytes, 0);
              return <ClientCard key={c.id} client={c} projects={own} bytes={bytes} />;
            })}
          </div>
        </section>
      )}

      {isSuccess && loose.length > 0 && <LooseProjects projects={loose} clients={clients} />}
    </div>
  );
}
