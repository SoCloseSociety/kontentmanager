import { ArrowUpFromLine, Eye, HardDrive, Images, Link2, Unlink } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { ProjectPicker } from "@/components/projects/ProjectPicker";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { useCards, useDeleteMapping, useDetectCard, useEjectCard, useUpsertMapping } from "@/hooks/queries/useCards";
import { useProjects } from "@/hooks/queries/useProjects";
import { toast } from "@/lib/toast";

export function Cards() {
  const { data: cards = [] } = useCards();
  const { data: projects = [] } = useProjects(true);
  const upsertMapping = useUpsertMapping();
  const deleteMapping = useDeleteMapping();
  const eject = useEjectCard();
  const [managingUuid, setManagingUuid] = useState<string | null>(null);
  const detect = useDetectCard(managingUuid);
  const projectMap = new Map(projects.map((p) => [p.id, p]));

  const onAssign = async (projectId: string) => {
    if (!managingUuid) return;
    await upsertMapping.mutateAsync({ volume_uuid: managingUuid, project_id: projectId });
    toast.success("Support lie au projet");
  };

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Supports</h1>
        <p className="text-sm text-text-secondary">
          Branche une carte, une cle USB ou un SSD. Ouvre-le pour parcourir, visionner et importer.
        </p>
      </header>

      {cards.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title="Aucun support connecte"
          hint="Branche une carte SD, une cle USB ou un SSD. KontentManager le detecte automatiquement, meme deja inseree."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {cards.map((c) => {
            const linked = c.mapped_project_id ? projectMap.get(c.mapped_project_id) : null;
            const isManaging = c.volume_uuid === managingUuid;
            return (
              <Card key={c.volume_uuid}>
                <div className="flex flex-wrap items-center gap-4">
                  <HardDrive size={22} className="text-cyan-glow" />
                  <div className="min-w-0 flex-1">
                    <div className="font-display text-lg font-semibold">{c.volume_name ?? "Volume"}</div>
                    <div className="font-mono text-xs text-text-muted">
                      {c.device_model ?? "support"} {c.size_bytes ? `- ${(c.size_bytes / 1e12).toFixed(2)} To` : ""}
                    </div>
                  </div>
                  {linked ? (
                    <Badge tone="violet"><Link2 size={12} /> {linked.name}</Badge>
                  ) : (
                    <Badge tone="warning">Non assigne</Badge>
                  )}
                  <div className="flex flex-wrap justify-end gap-1">
                    <Link to={`/cards/${c.volume_uuid}`}>
                      <Button>
                        <Images size={14} /> Parcourir &amp; importer
                      </Button>
                    </Link>
                    <Button variant="ghost" onClick={() => setManagingUuid(isManaging ? null : c.volume_uuid)}>
                      <Eye size={14} /> {isManaging ? "Fermer" : "Gerer"}
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={eject.isPending}
                      onClick={() =>
                        eject.mutate(c.volume_uuid, {
                          onSuccess: () => toast.success(`${c.volume_name ?? "Support"} ejecte`),
                          onError: () => toast.error("Ejection impossible (support occupe ?)"),
                        })
                      }
                    >
                      <ArrowUpFromLine size={14} /> Ejecter
                    </Button>
                  </div>
                </div>

                {isManaging && (
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    {detect.data && (
                      <Card className="bg-bg-surface/60">
                        <h3 className="font-display text-sm font-semibold text-violet-glow">
                          Detection ({detect.data.level === 1 ? "carte liee" : detect.data.level === 2 ? "probabiliste" : "tri manuel"})
                        </h3>
                        <div className="mt-2 text-xs text-text-secondary">
                          Score : <span className="font-mono">{detect.data.score}</span>
                        </div>
                        <ul className="mt-2 flex flex-col gap-1 text-sm">
                          {detect.data.candidates.map((cand) => (
                            <li key={cand.project_id} className="flex justify-between">
                              <span>{cand.project_name}</span>
                              <span className="font-mono text-xs text-text-muted">{cand.score}</span>
                            </li>
                          ))}
                        </ul>
                      </Card>
                    )}
                    <div>
                      <div className="mb-1 text-xs font-medium text-text-secondary">
                        Lier ce support a un projet (detection automatique aux prochains branchements)
                      </div>
                      <ProjectPicker selectedId={c.mapped_project_id} onSelect={onAssign} />
                      {linked && (
                        <Button
                          variant="ghost"
                          className="mt-2"
                          disabled={deleteMapping.isPending}
                          onClick={() =>
                            deleteMapping.mutate(c.volume_uuid, {
                              onSuccess: () => toast.info("Lien support -> projet retire"),
                            })
                          }
                        >
                          <Unlink size={14} /> Retirer le lien
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
