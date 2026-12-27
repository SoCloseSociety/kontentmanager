import { Command } from "cmdk";
import { ArrowLeftRight, Boxes, Database, FolderOpen, Layers, LayoutDashboard, Plus, ScrollText, Settings, Zap } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!open) return null;

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-bg-void/80 pt-32 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border-default bg-bg-elevated/95 shadow-[0_24px_80px_rgba(139,92,246,0.3)]"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Command palette" className="flex flex-col">
          <Command.Input
            autoFocus
            placeholder="Que veux-tu faire ?"
            className="w-full border-b border-border-subtle bg-transparent px-4 py-3 text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
          <Command.List className="max-h-96 overflow-y-auto p-2">
            <Command.Empty className="px-3 py-4 text-sm text-text-muted">
              Aucun résultat.
            </Command.Empty>
            <Command.Group heading="Navigation" className="text-xs text-text-muted">
              <Item onSelect={() => go("/")} icon={LayoutDashboard} label="Dashboard" />
              <Item onSelect={() => go("/projects")} icon={FolderOpen} label="Projets" />
              <Item onSelect={() => go("/clients")} icon={Boxes} label="Clients" />
              <Item onSelect={() => go("/cards")} icon={Layers} label="Supports" />
              <Item onSelect={() => go("/triage")} icon={ArrowLeftRight} label="Tri manuel" />
              <Item onSelect={() => go("/library")} icon={Database} label="Librairie" />
              <Item onSelect={() => go("/compression")} icon={Zap} label="Compression" />
              <Item onSelect={() => go("/settings")} icon={Settings} label="Réglages" />
              <Item onSelect={() => go("/logs")} icon={ScrollText} label="Logs" />
            </Command.Group>
            <Command.Group heading="Actions" className="mt-2 text-xs text-text-muted">
              <Item
                onSelect={() => go("/projects?new=1")}
                icon={Plus}
                label="Nouveau projet"
              />
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  );
}

function Item({
  icon: Icon,
  label,
  onSelect,
}: {
  icon: React.ComponentType<{ size?: number }>;
  label: string;
  onSelect: () => void;
}) {
  return (
    <Command.Item
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-text-secondary aria-selected:bg-violet-core/15 aria-selected:text-violet-glow"
    >
      <Icon size={16} />
      <span>{label}</span>
    </Command.Item>
  );
}
