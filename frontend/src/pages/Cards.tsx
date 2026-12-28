import { ArrowUpFromLine, CircleCheck, CircleSlash, FolderPlus, HardDrive, Images, Link2, Loader2, TriangleAlert, Unlink } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { SavePath } from "@/components/cards/SavePath";
import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Gauge } from "@/components/ui/Gauge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Showcase } from "@/components/ui/Showcase";
import { useCards, useDeleteMapping, useDetectCard, useEjectCard, useMappings, useUpsertMapping } from "@/hooks/queries/useCards";
import { useDestinations, useImportHistory, useImportRuns } from "@/hooks/queries/useIngest";
import { useProjects } from "@/hooks/queries/useProjects";
import type { Card as Volume, Destination, ImportRun, Project } from "@/lib/api-types";
import { cn } from "@/lib/cn";
import { formatBytes, plural } from "@/lib/format";
import { savePath } from "@/lib/save-path";
import { toast } from "@/lib/toast";

const RECENT_IMPORTS = 5;

const day = (iso: string) => new Date(`${iso}Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function Cards() {
  const { data: cards = [], isSuccess } = useCards();
  const { data: projects = [], isSuccess: listed } = useProjects(true);
  const { data: destinations = [] } = useDestinations(null);
  const { data: runs = [] } = useImportRuns();
  const [linking, setLinking] = useState<string | null>(null);

  const runOf = (c: Volume) => runs.find((r) => r.volume_uuid === c.volume_uuid && r.status === "running");
  const diskOf = (c: Volume) => destinations.find((d) => d.volume_uuid === c.volume_uuid);
  const empty = isSuccess && cards.length === 0;
  // What is being copied first, then a card to empty rather than a disk that already stores the library.
  const next = cards.find(runOf) ?? cards.find((c) => !diskOf(c)?.has_library) ?? cards[0];
  const home = destinations[0];

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<Reader count={cards.length} />}
        title="Supports"
        actions={
          next ? (
            // Linking may open a form with its own main button: this one then steps back.
            <Link to={`/cards/${next.volume_uuid}`} className={buttonClass(linking ? "secondary" : "primary")}>
              <Images size={15} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{runOf(next) ? "Suivre l'import" : `Ouvrir ${next.volume_name ?? "le support"}`}</span>
            </Link>
          ) : (
            empty &&
            listed &&
            (projects.some((p) => p.status === "active") ? (
              <Link to="/library" className={buttonClass("secondary")}>
                <Images size={15} /> Voir la librairie
              </Link>
            ) : (
              <Link to="/projects?new=1" className={buttonClass("primary")}>
                <FolderPlus size={15} /> Préparer un projet
              </Link>
            ))
          )
        }
        aside={
          home && (
            <>
              <div>
                <h2 className="font-semibold">Où iront tes fichiers</h2>
                <p className="text-sm text-text-secondary">L'import copie sans rien effacer du support. Tu peux choisir un autre disque.</p>
              </div>
              <SavePath disk={home} parts={savePath({ client: null, project: null, days: [] })} adding={0} warning={null} />
            </>
          )
        }
      >
        {empty
          ? "Branche une carte SD, une clé USB ou un SSD : il apparaît ici tout seul."
          : isSuccess && `${plural(cards.length, "support")} ${cards.length > 1 ? "branchés" : "branché"}. Ouvre-en un pour choisir quoi importer.`}
      </Showcase>

      {cards.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] items-start gap-4">
          {cards.map((c) => (
            <VolumeCard
              key={c.volume_uuid}
              volume={c}
              disk={diskOf(c)}
              run={runOf(c)}
              linked={projects.find((p) => p.id === c.mapped_project_id)}
              linking={linking === c.volume_uuid}
              onLinking={(on) => setLinking(on ? c.volume_uuid : null)}
            />
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2 lg:items-start empty:hidden">
        <RecentImports />
        {isSuccess && listed && <KnownCards connected={cards} projects={projects} />}
      </div>
    </div>
  );
}

/** A card reader: a slot lights up for each connected drive. */
function Reader({ count }: { count: number }) {
  const off = count === 0;
  const line = off ? "stroke-text-muted" : "stroke-accent";
  const fill = off ? "fill-text-muted" : "fill-accent";
  const dash = off ? "5 5" : undefined;
  return (
    <>
      <ellipse cx="70" cy="101" rx="54" ry="4" className="fill-black/50" />
      <g className={off ? "breathe" : undefined}>
        <path d="M32 64V16a5 5 0 0 1 5-5h22l11 11v42Z" className={cn("fill-bg-surface", line)} strokeWidth="2" strokeDasharray={dash} />
        {[38, 46, 54].map((x) => (
          <rect key={x} x={x} y="18" width="4" height="11" rx="1.5" className={cn(fill, off ? "opacity-30" : "opacity-90")} />
        ))}
        <path d="M84 64V34a4 4 0 0 1 4-4h18a4 4 0 0 1 4 4v30Z" className={cn("fill-bg-surface", line)} strokeWidth="2" strokeDasharray={dash} />
        <rect x="90" y="18" width="14" height="12" rx="1.5" className={cn("fill-bg-hover", line)} strokeWidth="2" />
      </g>
      <rect x="16" y="56" width="108" height="40" rx="8" className={cn("fill-bg-elevated", line)} strokeWidth="2" />
      <rect x="28" y="64" width="46" height="4" rx="2" className="fill-bg-hover" />
      <rect x="82" y="64" width="30" height="4" rx="2" className="fill-bg-hover" />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} cx={32 + i * 11} cy="82" r="3" className={i < count ? "fill-accent" : "fill-bg-hover"} />
      ))}
    </>
  );
}

const OUTCOME = {
  completed: { label: "Terminé", icon: CircleCheck, tone: "text-success" },
  running: { label: "En cours", icon: Loader2, tone: "text-accent" },
  cancelled: { label: "Arrêté", icon: CircleSlash, tone: "text-text-secondary" },
  partial: { label: "Incomplet", icon: TriangleAlert, tone: "text-warning" },
};

function RecentImports() {
  const { data: imports = [] } = useImportHistory();
  if (imports.length === 0) return null;
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="font-semibold">Derniers imports</h2>
        <Link to="/logs" className="text-sm text-text-secondary hover:text-accent">
          Tout l'historique
        </Link>
      </div>
      <ul className="mt-2 flex flex-col divide-y divide-border-subtle">
        {imports.slice(0, RECENT_IMPORTS).map((i) => {
          const o = OUTCOME[i.status as keyof typeof OUTCOME] ?? OUTCOME.partial;
          return (
            <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-40">
                <span className="block truncate">{i.volume_name ?? "Support inconnu"}</span>
                <span className="block text-xs text-text-secondary">
                  {day(i.started_at)} · {plural(i.total_files ?? 0, "fichier")} · {formatBytes(i.total_bytes ?? 0)}
                </span>
              </span>
              <span className={`flex items-center gap-1.5 text-xs ${o.tone}`}>
                <o.icon size={14} className={i.status === "running" ? "animate-spin" : ""} /> {o.label}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Drives remembered for a project but not plugged in right now. */
function KnownCards({ connected, projects }: { connected: Volume[]; projects: Project[] }) {
  const { data: mappings = [] } = useMappings();
  const unlink = useDeleteMapping();
  const away = mappings
    .filter((m) => !connected.some((c) => c.volume_uuid === m.volume_uuid))
    .flatMap((m) => {
      const project = projects.find((p) => p.id === m.project_id);
      return project ? [{ ...m, project }] : [];
    });
  if (away.length === 0) return null;
  return (
    <Card>
      <h2 className="font-semibold">Supports reconnus</h2>
      <p className="text-sm text-text-secondary">Au prochain branchement, leur projet sera proposé tout seul.</p>
      <ul className="mt-2 flex flex-col divide-y divide-border-subtle">
        {away.map((m) => {
          const name = m.volume_name ?? "Support sans nom";
          return (
            <li key={m.volume_uuid} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm">
              <span className="min-w-0 flex-1 basis-40">
                <span className="block truncate">{name}</span>
                <Link to={`/projects/${m.project.id}`} className="block truncate text-xs text-text-secondary hover:text-accent">
                  {m.project.name}
                </Link>
              </span>
              <Button
                variant="ghost"
                aria-label={`Retirer le lien de ${name}`}
                disabled={unlink.isPending}
                onClick={() => unlink.mutate(m.volume_uuid, { onSuccess: () => toast.info("Lien retiré") })}
              >
                <Unlink size={15} /> Retirer le lien
              </Button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

type VolumeProps = {
  volume: Volume;
  disk?: Destination;
  run?: ImportRun;
  linked?: Project;
  linking: boolean;
  onLinking: (on: boolean) => void;
};

function VolumeCard({ volume: c, disk, run, linked, linking, onLinking }: VolumeProps) {
  const link = useUpsertMapping();
  const unlink = useDeleteMapping();
  const eject = useEjectCard();
  const detect = useDetectCard(linking ? c.volume_uuid : null);
  const name = c.volume_name ?? "Support";
  const guess = detect.data?.candidates.find((x) => x.project_id !== c.mapped_project_id);

  const assign = (projectId: string) =>
    link.mutate(
      { volume_uuid: c.volume_uuid, project_id: projectId },
      {
        onSuccess: () => {
          onLinking(false);
          toast.success(`${name} est lié au projet`);
        },
      },
    );

  return (
    <Card className="flex flex-col gap-4 p-5">
      <Link to={`/cards/${c.volume_uuid}`} className="group flex min-w-0 items-center gap-4">
        <span className="vitrine flex h-14 w-14 shrink-0 items-center justify-center rounded-[14px] border border-accent/40 text-accent">
          <HardDrive size={24} />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold group-hover:text-accent">{name}</h2>
          <p className="truncate text-sm text-text-secondary">
            {formatBytes(c.size_bytes)}
            {c.device_model && ` · ${c.device_model}`}
          </p>
        </div>
      </Link>

      {disk?.free_bytes != null && (
        <div className="flex flex-col gap-1.5">
          <Gauge free={disk.free_bytes} total={disk.total_bytes} />
          <span className="text-xs text-text-secondary">{formatBytes(disk.free_bytes)} libres</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Badge tone={linked ? "accent" : "default"}>
          <Link2 size={13} /> <span className="min-w-0 truncate">{linked ? linked.name : "Aucun projet lié"}</span>
        </Badge>
        {disk?.has_library && <Badge>Contient ta librairie</Badge>}
      </div>
      {run && <ProgressBar label={`Import de ${name}`} value={run.progress.bytes_done} total={run.progress.bytes_total} />}

      <div className="flex flex-wrap gap-2">
        <Link to={`/cards/${c.volume_uuid}`} className={buttonClass("secondary")}>
          <Images size={15} /> {run ? "Suivre l'import" : "Parcourir"}
        </Link>
        <Button variant="ghost" aria-expanded={linking} onClick={() => onLinking(!linking)}>
          {linking ? "Fermer" : linked ? "Changer de projet" : "Lier à un projet"}
        </Button>
        <Button
          variant="ghost"
          disabled={eject.isPending || !!run}
          title={run ? "Attends la fin de l'import pour éjecter" : undefined}
          onClick={() => eject.mutate(c.volume_uuid, { onSuccess: () => toast.success(`${name} éjecté`) })}
        >
          <ArrowUpFromLine size={15} /> Éjecter
        </Button>
      </div>

      {linking && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-text-secondary">Le projet lié sera proposé tout seul au prochain branchement.</p>
          {guess && (
            <Button variant="secondary" className="w-fit max-w-full" disabled={link.isPending} onClick={() => assign(guess.project_id)}>
              <Link2 size={15} /> <span className="truncate">Suggéré : {guess.project_name}</span>
            </Button>
          )}
          <ProjectPicker selectedId={c.mapped_project_id} onSelect={assign} />
          {linked && (
            <Button
              variant="ghost"
              className="w-fit"
              disabled={unlink.isPending}
              onClick={() => unlink.mutate(c.volume_uuid, { onSuccess: () => toast.info("Lien retiré") })}
            >
              <Unlink size={15} /> Retirer le lien
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
