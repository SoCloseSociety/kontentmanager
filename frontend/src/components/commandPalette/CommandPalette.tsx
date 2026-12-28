import { Command } from "cmdk";
import {
  ArrowLeftRight,
  Boxes,
  Database,
  FolderOpen,
  HardDrive,
  History,
  House,
  Plus,
  Settings,
  ShieldCheck,
  SunMoon,
  Zap,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useCards } from "@/hooks/queries/useCards";
import { useStartCheck } from "@/hooks/queries/useProtection";
import { useProjects } from "@/hooks/queries/useProjects";
import { useUpdateSettings } from "@/hooks/queries/useSettings";
import { onPaletteOpen } from "@/lib/palette";

type Icon = React.ComponentType<{ size?: number; className?: string }>;

const PAGES: Array<[string, string, Icon]> = [
  ["/", "Accueil", House],
  ["/cards", "Supports", HardDrive],
  ["/projects", "Projets", FolderOpen],
  ["/library", "Librairie", Database],
  ["/triage", "Tri", ArrowLeftRight],
  ["/compression", "Compression", Zap],
  ["/clients", "Clients", Boxes],
  ["/logs", "Historique", History],
  ["/settings", "Réglages", Settings],
];

/** "reglages" must find "Réglages". */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data: cards = [] } = useCards();
  const { data: projects = [] } = useProjects(true);
  const check = useStartCheck();
  const settings = useUpdateSettings();

  useEffect(() => onPaletteOpen(() => setOpen(true)), []);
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

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  const group = "text-xs text-text-muted [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]" onClick={() => setOpen(false)}>
      <div
        role="dialog"
        aria-modal
        aria-label="Recherche"
        className="w-full max-w-lg overflow-hidden rounded-[14px] border border-border-default bg-bg-elevated shadow-[var(--shadow-float)]"
        onClick={(e) => e.stopPropagation()}
      >
        <Command label="Recherche" filter={(_value, query, keywords) => (plain(query).split(/\s+/).every((w) => plain((keywords ?? []).join(" ")).includes(w)) ? 1 : 0)}>
          <Command.Input
            autoFocus
            placeholder="Un support, un projet, une action..."
            className="w-full border-b border-border-subtle bg-transparent px-4 py-3.5 text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
          <Command.List className="max-h-[56vh] overflow-y-auto p-2">
            <Command.Empty className="px-3 py-4 text-sm text-text-muted">Aucun résultat. Pour retrouver un fichier, va dans la Librairie.</Command.Empty>
            {cards.length > 0 && (
              <Command.Group heading="Supports branchés" className={group}>
                {cards.map((c) => (
                  <Item
                    key={c.volume_uuid}
                    id={`card ${c.volume_uuid}`}
                    icon={HardDrive}
                    label={`Importer ${c.volume_name ?? "ce support"}`}
                    onSelect={run(() => navigate(`/cards/${c.volume_uuid}`))}
                  />
                ))}
              </Command.Group>
            )}
            <Command.Group heading="Actions" className={group}>
              <Item id="new" icon={Plus} label="Nouveau projet" onSelect={run(() => navigate("/projects?new=1"))} />
              <Item
                id="check"
                icon={ShieldCheck}
                label="Contrôler toute la librairie"
                onSelect={run(() => check.mutate(null, { onSuccess: () => navigate("/settings#integrite") }))}
              />
              <Item
                id="theme"
                icon={SunMoon}
                label="Changer de thème clair / sombre"
                onSelect={run(() => settings.mutate({ theme: document.documentElement.dataset.theme === "light" ? "dark" : "light" }))}
              />
            </Command.Group>
            <Command.Group heading="Aller à" className={group}>
              {PAGES.map(([to, label, icon]) => (
                <Item key={to} id={`page ${to}`} icon={icon} label={label} onSelect={run(() => navigate(to))} />
              ))}
            </Command.Group>
            {projects.length > 0 && (
              <Command.Group heading="Projets" className={group}>
                {projects.map((p) => (
                  <Item key={p.id} id={`project ${p.id}`} icon={FolderOpen} label={p.name} onSelect={run(() => navigate(`/projects/${p.id}`))} />
                ))}
              </Command.Group>
            )}
          </Command.List>
          <div className="hidden gap-4 border-t border-border-subtle px-4 py-2 text-xs text-text-secondary sm:flex" aria-hidden>
            <span>↑ ↓ pour choisir</span>
            <span>Entrée pour ouvrir</span>
            <span>Échap pour fermer</span>
          </div>
        </Command>
      </div>
    </div>
  );
}

function Item({ id, icon: Icon, label, onSelect }: { id: string; icon: Icon; label: string; onSelect: () => void }) {
  return (
    <Command.Item
      // cmdk matches on keywords and highlights by value: two homonyms must not share one.
      value={id}
      keywords={[label]}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2 text-sm text-text-secondary aria-selected:bg-accent/8 aria-selected:text-text-primary"
    >
      <Icon size={16} className="shrink-0" />
      <span className="min-w-0 truncate">{label}</span>
    </Command.Item>
  );
}
