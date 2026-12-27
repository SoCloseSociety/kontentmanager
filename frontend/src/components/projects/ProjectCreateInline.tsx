import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useCreateClient, useClients } from "@/hooks/queries/useClients";
import { useCreateProject } from "@/hooks/queries/useProjects";

const PALETTE = [
  "#8B5CF6",
  "#06B6D4",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#A78BFA",
  "#22D3EE",
  "#3B82F6",
];

type Props = {
  onCreated?: (projectId: string) => void;
  onCancel?: () => void;
};

export function ProjectCreateInline({ onCreated, onCancel }: Props) {
  const clients = useClients();
  const createProject = useCreateProject();
  const createClient = useCreateClient();

  const [name, setName] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [newClientName, setNewClientName] = useState("");
  const [color, setColor] = useState<string>(PALETTE[0]);
  const [description, setDescription] = useState("");

  const canSubmit = name.trim().length > 0 && !createProject.isPending && !createClient.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    try {
      let effectiveClientId = clientId;
      if (!effectiveClientId && newClientName.trim()) {
        const c = await createClient.mutateAsync(newClientName.trim());
        effectiveClientId = c.id;
        // If the project then fails, a retry must reuse this client, not trip on its own duplicate.
        setClientId(c.id);
        setNewClientName("");
      }
      const created = await createProject.mutateAsync({
        name: name.trim(),
        client_id: effectiveClientId,
        color_hex: color,
        description: description.trim() || null,
      });
      onCreated?.(created.id);
    } catch {
      // Already reported by the global mutation toast; keep the form filled for a retry.
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-bg-elevated/60 p-5 backdrop-blur-xl"
    >
      <div>
        <label className="mb-1 block text-xs font-medium text-text-secondary">Nom du projet</label>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mariage Dupont, Clip été..." />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-text-secondary">Client</label>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={clientId ?? ""}
            onChange={(e) => setClientId(e.target.value || null)}
            className="min-w-0 flex-1 basis-32 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm text-text-primary outline-none focus:border-cyan-glow"
          >
            <option value="">Aucun / nouveau</option>
            {clients.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Input
            placeholder="Ou nouveau client..."
            value={newClientName}
            disabled={!!clientId}
            onChange={(e) => setNewClientName(e.target.value)}
            className="min-w-0 flex-1 basis-32"
          />
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-text-secondary">Couleur d'accent</label>
        <div className="flex flex-wrap gap-2">
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className="h-8 w-8 rounded-full border-2 transition-transform hover:scale-110"
              style={{
                backgroundColor: c,
                borderColor: color === c ? "#F0F0FF" : "transparent",
              }}
              aria-label={`Accent ${c}`}
            />
          ))}
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-text-secondary">Description (optionnel)</label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm text-text-primary outline-none focus:border-cyan-glow"
        />
      </div>

      <div className="mt-2 flex items-center gap-2">
        <Button type="submit" disabled={!canSubmit}>
          Créer le projet
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
        )}
      </div>
    </form>
  );
}
