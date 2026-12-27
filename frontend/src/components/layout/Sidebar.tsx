import { ArrowLeftRight, Boxes, Database, FolderOpen, HardDrive, LayoutDashboard, ScrollText, Settings, ShieldCheck, Zap } from "lucide-react";
import { NavLink } from "react-router-dom";

import { Logo, LogoMark } from "@/components/ui/Logo";
import { cn } from "@/lib/cn";

type Entry = { to: string; label: string; icon: React.ComponentType<{ size?: number }> };

const NAV: Entry[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/cards", label: "Supports", icon: HardDrive },
  { to: "/library", label: "Librairie", icon: Database },
  { to: "/projects", label: "Projets", icon: FolderOpen },
  { to: "/triage", label: "Tri manuel", icon: ArrowLeftRight },
  { to: "/clients", label: "Clients", icon: Boxes },
  { to: "/compression", label: "Compression", icon: Zap },
  { to: "/settings", label: "Réglages", icon: Settings },
  { to: "/logs", label: "Logs", icon: ScrollText },
];

export function Sidebar() {
  return (
    <nav className="group flex h-full w-16 flex-col items-stretch gap-1 border-r border-border-subtle bg-bg-deep/80 p-2 backdrop-blur-xl transition-[width] duration-200 focus-within:w-56 hover:w-56">
      <div className="mb-2 flex items-center py-3 pl-1.5">
        <span className="group-focus-within:hidden group-hover:hidden">
          <LogoMark size={28} />
        </span>
        <span className="hidden group-focus-within:block group-hover:block">
          <Logo />
        </span>
      </div>
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === "/"}
          title={label}
          aria-label={label}
          className={({ isActive }) =>
            cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
              isActive
                ? "bg-violet-core/15 text-violet-glow"
                : "text-text-secondary hover:bg-bg-surface hover:text-text-primary",
            )
          }
        >
          <span className="shrink-0"><Icon size={18} /></span>
          <span className="hidden whitespace-nowrap opacity-0 transition-opacity group-focus-within:inline-block group-focus-within:opacity-100 group-hover:inline-block group-hover:opacity-100">
            {label}
          </span>
        </NavLink>
      ))}
      <div className="mt-auto flex items-center justify-center pl-1">
        <ShieldCheck size={16} className="text-text-muted" />
        <span className="hidden pl-2 text-xs text-text-muted group-focus-within:inline group-hover:inline">
          100% local
        </span>
      </div>
    </nav>
  );
}
