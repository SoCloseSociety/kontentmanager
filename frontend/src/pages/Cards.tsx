import { ArrowUpFromLine, HardDrive, Images, Link2, Unlink } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHead } from "@/components/ui/PageHead";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useCards, useDeleteMapping, useDetectCard, useEjectCard, useUpsertMapping } from "@/hooks/queries/useCards";
import { useImportRuns } from "@/hooks/queries/useIngest";
import { useProjects } from "@/hooks/queries/useProjects";
import type { Card as Volume, Project } from "@/lib/api-types";
import { formatBytes } from "@/lib/format";
import { toast } from "@/lib/toast";

export function Cards() {
  const { data: cards = [], isSuccess } = useCards();
  const { data: projects = [] } = useProjects(true);

  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Supports">Ouvre un support pour regarder ce qu'il contient, choisir et importer.</PageHead>
      {isSuccess && cards.length === 0 ? (
        <EmptyState icon={HardDrive} title="Aucun support connecté" hint="Branche une carte SD, une clé USB ou un SSD : il apparaît ici tout seul." />
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))] items-start gap-4">
          {cards.map((c) => (
            <VolumeCard key={c.volume_uuid} volume={c} linked={projects.find((p) => p.id === c.mapped_project_id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function VolumeCard({ volume: c, linked }: { volume: Volume; linked?: Project }) {
  const [linking, setLinking] = useState(false);
  const { data: runs = [] } = useImportRuns();
  const link = useUpsertMapping();
  const unlink = useDeleteMapping();
  const eject = useEjectCard();
  const detect = useDetectCard(linking ? c.volume_uuid : null);
  const run = runs.find((r) => r.volume_uuid === c.volume_uuid && r.status === "running");
  const name = c.volume_name ?? "Support";
  const guess = detect.data?.candidates.find((x) => x.project_id !== c.mapped_project_id);

  const assign = (projectId: string) =>
    link.mutate(
      { volume_uuid: c.volume_uuid, project_id: projectId },
      {
        onSuccess: () => {
          setLinking(false);
          toast.success(`${name} est lié au projet`);
        },
      },
    );

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex min-w-0 items-center gap-4">
        <span className="vitrine flex h-14 w-14 shrink-0 items-center justify-center rounded-[14px] border border-accent/40 text-accent">
          <HardDrive size={24} />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{name}</h2>
          <p className="truncate text-sm text-text-secondary">
            {formatBytes(c.size_bytes)}
            {c.device_model && ` · ${c.device_model}`}
          </p>
        </div>
      </div>

      <Badge tone={linked ? "accent" : "default"} className="w-fit">
        <Link2 size={13} /> <span className="min-w-0 truncate">{linked ? linked.name : "Aucun projet lié"}</span>
      </Badge>
      {run && <ProgressBar label={`Import de ${name}`} value={run.progress.bytes_done} total={run.progress.bytes_total} />}

      <div className="flex flex-wrap gap-2">
        <Link to={`/cards/${c.volume_uuid}`} className={buttonClass("primary")}>
          <Images size={15} /> {run ? "Suivre l'import" : "Parcourir et importer"}
        </Link>
        <Button variant="secondary" aria-expanded={linking} onClick={() => setLinking((v) => !v)}>
          {linking ? "Fermer" : linked ? "Changer de projet" : "Lier à un projet"}
        </Button>
        <Button
          variant="ghost"
          disabled={eject.isPending || !!run}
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
