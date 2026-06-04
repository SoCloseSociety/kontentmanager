import { Command } from "cmdk";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { ProjectCreateInline } from "./ProjectCreateInline";
import { Button } from "@/components/ui/Button";
import { useProjects } from "@/hooks/queries/useProjects";
import { useClients } from "@/hooks/queries/useClients";
import type { Project } from "@/lib/api-types";

type Props = {
  selectedId?: string | null;
  onSelect: (projectId: string) => void;
};

export function ProjectPicker({ selectedId, onSelect }: Props) {
  const { data: projects = [] } = useProjects(true);
  const { data: clients = [] } = useClients();
  const [showInline, setShowInline] = useState(false);
  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const active = projects.filter((p) => p.status === "active");
  const archived = projects.filter((p) => p.status === "archived");
  const recents = active.slice(0, 5);

  const renderItem = (p: Project) => (
    <Command.Item
      key={p.id}
      value={`${p.name} ${clientMap.get(p.client_id ?? "")?.name ?? ""}`}
      onSelect={() => onSelect(p.id)}
      className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${
        selectedId === p.id ? "bg-violet-core/20 text-violet-glow" : "text-text-secondary hover:bg-bg-surface"
      }`}
    >
      <span
        className="inline-block h-2.5 w-2.5 rounded-full"
        style={{ backgroundColor: p.color_hex ?? "#8B5CF6" }}
      />
      <span className="flex-1 truncate font-medium text-text-primary">{p.name}</span>
      <span className="truncate text-xs text-text-muted">
        {clientMap.get(p.client_id ?? "")?.name ?? "·"}
      </span>
    </Command.Item>
  );

  if (showInline) {
    return (
      <ProjectCreateInline
        onCreated={(id) => {
          setShowInline(false);
          onSelect(id);
        }}
        onCancel={() => setShowInline(false)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border-subtle bg-bg-elevated/60 p-3 backdrop-blur-xl">
      <Command className="flex flex-col gap-1" label="Project picker">
        <Command.Input
          placeholder="Rechercher un projet..."
          className="w-full rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm text-text-primary outline-none focus:border-cyan-glow"
        />
        <Command.List className="mt-2 max-h-72 overflow-y-auto">
          {recents.length > 0 && (
            <Command.Group heading="Récents" className="text-xs text-text-muted">
              {recents.map(renderItem)}
            </Command.Group>
          )}
          {active.length > 0 && (
            <Command.Group heading="Actifs" className="mt-2 text-xs text-text-muted">
              {active.map(renderItem)}
            </Command.Group>
          )}
          {archived.length > 0 && (
            <Command.Group heading="Archivés" className="mt-2 text-xs text-text-muted">
              {archived.map(renderItem)}
            </Command.Group>
          )}
          <Command.Empty className="px-3 py-4 text-sm text-text-muted">
            Aucun projet trouvé.
          </Command.Empty>
        </Command.List>
      </Command>
      <Button variant="secondary" onClick={() => setShowInline(true)} className="w-full">
        <Plus size={16} /> Nouveau projet
      </Button>
    </div>
  );
}
