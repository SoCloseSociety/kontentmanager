import { History, Search, Settings } from "lucide-react";
import { Link, NavLink } from "react-router-dom";

import { LogoMark } from "@/components/ui/Logo";
import { useCards } from "@/hooks/queries/useCards";
import { useActivities } from "@/hooks/useActivities";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/format";
import { openPalette } from "@/lib/palette";

const NAV = [
  { to: "/", label: "Accueil" },
  { to: "/cards", label: "Supports" },
  { to: "/projects", label: "Projets" },
  { to: "/library", label: "Librairie" },
  { to: "/triage", label: "Tri" },
  { to: "/compression", label: "Compression" },
  { to: "/clients", label: "Clients" },
];

const item = "rounded-[10px] border px-3 py-1.5 text-sm transition-colors";
const idle = "border-transparent text-text-secondary hover:bg-bg-hover hover:text-text-primary";
const active = "border-accent/30 bg-accent/8 font-semibold text-accent";

export function TopBar() {
  const { data: cards = [] } = useCards();
  const activities = useActivities();
  return (
    <header className="z-30 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border-subtle bg-bg-deep px-4 py-2.5 sm:px-6">
      <Link to="/" className="flex items-center gap-2.5" aria-label="KontentManager, accueil">
        <LogoMark size={24} />
        <span className="overline-label hidden sm:inline">KontentManager</span>
      </Link>

      <nav aria-label="Navigation principale" className="order-last flex w-full flex-wrap gap-1 xl:order-none xl:w-auto xl:flex-1">
        {NAV.map(({ to, label }) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => cn(item, "max-sm:px-2", isActive ? active : idle)}>
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        {activities.slice(0, 2).map((a) => (
          <Link
            key={a.id}
            to={a.to}
            className="relative flex min-w-0 items-center gap-2 overflow-hidden rounded-[10px] border border-accent/40 bg-bg-surface px-2.5 py-1 text-xs text-text-primary"
          >
            <span className="absolute inset-y-0 left-0 bg-accent/20 transition-[width] duration-500" style={{ width: `${a.percent}%` }} />
            <span className="relative max-w-36 truncate">{a.label}</span>
            {a.percent > 0 && <span className="relative font-mono text-text-secondary">{Math.round(a.percent)} %</span>}
          </Link>
        ))}
        {activities.length === 0 && (
          <Link
            to="/cards"
            className="hidden items-center gap-2 rounded-[10px] border border-border-subtle bg-bg-surface px-2.5 py-1 text-xs text-text-secondary hover:border-accent sm:flex"
          >
            <span className={`h-2 w-2 rounded-full ${cards.length > 0 ? "bg-success" : "bg-text-muted"}`} />
            {cards.length > 0 ? `${plural(cards.length, "support")} branché${cards.length > 1 ? "s" : ""}` : "Aucun support"}
          </Link>
        )}
        <button onClick={openPalette} title="Rechercher (Cmd K)" aria-label="Rechercher" className={cn(item, idle, "px-2")}>
          <Search size={17} />
        </button>
        <NavLink to="/logs" title="Historique" aria-label="Historique" className={({ isActive }) => cn(item, "px-2", isActive ? active : idle)}>
          <History size={17} />
        </NavLink>
        <NavLink to="/settings" title="Réglages" aria-label="Réglages" className={({ isActive }) => cn(item, "px-2", isActive ? active : idle)}>
          <Settings size={17} />
        </NavLink>
      </div>
    </header>
  );
}
