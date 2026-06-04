import { motion } from "framer-motion";
import { FolderInput, FolderTree, HardDrive, Images, Layers, Library as LibraryIcon, Loader2, Zap } from "lucide-react";
import { Link } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SonarPing } from "@/components/ui/SonarPing";
import { LogoMark } from "@/components/ui/Logo";
import { useCards, useCardSummary } from "@/hooks/queries/useCards";
import { pendingJobCount, useCompressionJobs } from "@/hooks/queries/useCompression";
import { useProjects } from "@/hooks/queries/useProjects";
import type { Card as CardType } from "@/lib/api-types";

const CATEGORY_LABELS: Record<string, string> = {
  video: "videos",
  photo: "photos",
  raw: "RAW",
  audio: "audio",
  sidecar: "sidecars",
  other: "fichiers",
};

function formatBytes(n: number | null): string {
  if (n === null) return "?";
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} To`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)} Mo`;
  return `${(n / 1e3).toFixed(0)} Ko`;
}

function SupportCard({ card }: { card: CardType }) {
  const summary = useCardSummary(card.volume_uuid);
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <HardDrive size={22} className="text-cyan-glow" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg font-semibold">{card.volume_name ?? "Volume"}</div>
          <div className="text-xs text-text-muted">
            {card.device_model ?? "support"} · {formatBytes(card.size_bytes)}
          </div>
        </div>
      </div>

      {summary.isPending ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <Loader2 size={14} className="animate-spin" /> Analyse du contenu...
        </div>
      ) : summary.data ? (
        <>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-2xl font-semibold">{summary.data.total_files}</span>
            <span className="text-sm text-text-secondary">fichiers · {formatBytes(summary.data.total_bytes)}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {Object.entries(summary.data.by_category).map(([cat, n]) => (
              <span key={cat} className="rounded-full bg-bg-void/50 px-2 py-0.5 text-xs text-text-secondary">
                {n} {CATEGORY_LABELS[cat] ?? cat}
              </span>
            ))}
          </div>
        </>
      ) : (
        <div className="text-sm text-text-muted">Resume indisponible.</div>
      )}

      <div className="mt-1 flex gap-2">
        <Link to="/cards" className="flex-1">
          <Button variant="ghost" className="w-full">
            <FolderTree size={14} /> Explorer
          </Button>
        </Link>
        <Link to="/cards" className="flex-1">
          <Button variant="secondary" className="w-full">
            <FolderInput size={14} /> Importer
          </Button>
        </Link>
      </div>
    </Card>
  );
}

export function Dashboard() {
  const cards = useCards();
  const projects = useProjects();
  const jobs = useCompressionJobs();

  const connected = cards.data ?? [];
  const active = (projects.data ?? []).filter((p) => p.status === "active");
  const queued = pendingJobCount(jobs.data ?? []);
  const hasCard = connected.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="flex items-center gap-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 px-5 py-4 backdrop-blur-xl"
      >
        {hasCard ? (
          <>
            <SonarPing size={40} />
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xl font-semibold">
                {connected.length} support{connected.length > 1 ? "s" : ""} connecte{connected.length > 1 ? "s" : ""}
              </h1>
              <p className="truncate text-sm text-text-secondary">
                {connected.map((c) => c.volume_name ?? c.volume_uuid).join(" · ")}
              </p>
            </div>
            <Link to="/cards">
              <Button variant="secondary">Gerer</Button>
            </Link>
          </>
        ) : (
          <>
            <LogoMark size={40} />
            <div className="flex-1">
              <h1 className="font-display text-xl font-semibold">En attente d'un support</h1>
              <p className="text-sm text-text-secondary">
                Branche une carte SD, une cle USB ou un SSD externe. KontentManager detecte tout seul.
              </p>
            </div>
          </>
        )}
      </motion.section>

      {/* First-run onboarding: 3 steps when nothing is connected yet. */}
      {!hasCard && (
        <section className="grid gap-3 sm:grid-cols-3">
          {[
            { n: "1", t: "Branche un support", d: "Carte SD, USB ou SSD. Detection automatique." },
            { n: "2", t: "Parcours & selectionne", d: "Galerie ou Fichiers, visionne, coche ce que tu veux." },
            { n: "3", t: "Importe vers un projet", d: "Copie verifiee par hash, vers l'interne ou ton disque." },
          ].map((s) => (
            <Card key={s.n} className="flex flex-col gap-1">
              <span className="font-display text-2xl font-semibold text-violet-glow">{s.n}</span>
              <span className="font-display text-sm font-semibold">{s.t}</span>
              <span className="text-xs text-text-muted">{s.d}</span>
            </Card>
          ))}
        </section>
      )}

      {/* Per-support content + quick actions */}
      {hasCard && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-sm uppercase tracking-wider text-text-muted">Supports connectes</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {connected.map((c) => (
              <SupportCard key={c.volume_uuid} card={c} />
            ))}
          </div>
        </section>
      )}

      {/* Stats + quick actions */}
      <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Link to="/projects">
          <Card className="h-full transition-colors hover:border-violet-core/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-text-secondary">Projets actifs</span>
              <Layers size={18} className="text-violet-glow" />
            </div>
            <div className="font-display text-3xl font-semibold">{active.length}</div>
          </Card>
        </Link>
        <Link to="/cards">
          <Card className="h-full transition-colors hover:border-cyan-core/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-text-secondary">Supports</span>
              <HardDrive size={18} className="text-cyan-glow" />
            </div>
            <div className="font-display text-3xl font-semibold">{connected.length}</div>
          </Card>
        </Link>
        <Link to="/library">
          <Card className="h-full transition-colors hover:border-emerald-500/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-text-secondary">Librairie</span>
              <LibraryIcon size={18} className="text-emerald-400" />
            </div>
            <div className="flex items-center gap-1 font-display text-lg font-semibold">
              <Images size={18} /> Parcourir
            </div>
          </Card>
        </Link>
        <Link to="/compression">
          <Card className="h-full transition-colors hover:border-warning/50">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-text-secondary">Queue compression</span>
              <Zap size={18} className="text-warning" />
            </div>
            <div className="font-display text-3xl font-semibold">{queued}</div>
          </Card>
        </Link>
      </section>
    </div>
  );
}
