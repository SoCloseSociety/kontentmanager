import { useId, useState } from "react";

import { Button } from "@/components/ui/Button";
import { fieldClass, Input, Select } from "@/components/ui/Input";
import { useCreateClient, useClients } from "@/hooks/queries/useClients";
import { useCreateProject } from "@/hooks/queries/useProjects";

const PALETTE = [
  ["#7C8CFF", "Violet"],
  ["#45C9E6", "Cyan"],
  ["#34E5A0", "Menthe"],
  ["#E8B13A", "Ambre"],
  ["#FF7A5C", "Corail"],
  ["#FF6FAE", "Rose"],
  ["#C58BFF", "Lilas"],
  ["#A3B1BD", "Acier"],
];

type Props = {
  onCreated?: (projectId: string) => void;
  onCancel?: () => void;
};

export function ProjectCreateInline({ onCreated, onCancel }: Props) {
  const clients = useClients();
  const createProject = useCreateProject();
  const createClient = useCreateClient();

  const formId = useId();
  const [name, setName] = useState("");
  const [clientId, setClientId] = useState<string | null>(null);
  const [newClientName, setNewClientName] = useState("");
  const [color, setColor] = useState<string>(PALETTE[0][0]);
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
      className="flex flex-col gap-3 rounded-[14px] border border-border-subtle bg-bg-deep p-5"
    >
      <div>
        <label htmlFor={`${formId}-name`} className="mb-1 block text-xs font-medium text-text-secondary">Nom du projet</label>
        <Input id={`${formId}-name`} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mariage Dupont, Clip été..." />
      </div>

      <div>
        <label htmlFor={`${formId}-client`} className="mb-1 block text-xs font-medium text-text-secondary">Client</label>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            id={`${formId}-client`}
            value={clientId ?? ""}
            onChange={(e) => setClientId(e.target.value || null)}
            className="flex-1 basis-32"
          >
            <option value="">Aucun / nouveau</option>
            {clients.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Input
            aria-label="Nouveau client"
            placeholder="Ou nouveau client..."
            value={newClientName}
            disabled={!!clientId}
            onChange={(e) => setNewClientName(e.target.value)}
            className="min-w-0 flex-1 basis-32"
          />
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-medium text-text-secondary">Couleur</div>
        <div role="group" aria-label="Couleur" className="flex flex-wrap gap-2">
          {PALETTE.map(([c, label]) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`h-9 w-9 rounded-[10px] ring-offset-2 ring-offset-bg-deep transition-shadow ${color === c ? "ring-2 ring-text-primary" : "hover:ring-2 hover:ring-border-default"}`}
              style={{ backgroundColor: c }}
              aria-label={label}
              aria-pressed={color === c}
            />
          ))}
        </div>
      </div>

      <div>
        <label htmlFor={`${formId}-text`} className="mb-1 block text-xs font-medium text-text-secondary">Description (optionnel)</label>
        <textarea
          id={`${formId}-text`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          className={`w-full ${fieldClass}`}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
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
