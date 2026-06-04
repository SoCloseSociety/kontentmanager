import { Boxes, Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { useClients, useCreateClient } from "@/hooks/queries/useClients";

export function Clients() {
  const { data: clients = [] } = useClients();
  const createClient = useCreateClient();
  const [name, setName] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createClient.mutateAsync(name.trim());
    setName("");
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Clients</h1>
        <p className="text-sm text-text-secondary">
          Les clients regroupent tes projets dans la librairie.
        </p>
      </header>
      <form onSubmit={submit} className="flex items-end gap-2">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-medium text-text-secondary">Nouveau client</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Studio Nord, Agence Media..." />
        </div>
        <Button type="submit" disabled={!name.trim()}>
          <Plus size={16} /> Ajouter
        </Button>
      </form>
      {clients.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title="Aucun client"
          hint="Optionnel : cree un client pour regrouper plusieurs projets. Tes projets peuvent aussi exister sans client."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => (
            <Card key={c.id}>
              <div className="font-display text-lg font-semibold">{c.name}</div>
              <div className="font-mono text-xs text-text-muted">{c.slug}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
