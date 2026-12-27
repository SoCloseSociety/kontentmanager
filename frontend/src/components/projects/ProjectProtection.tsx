import { Copy, FileCheck2, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { DiskChoice } from "@/components/cards/DiskChoice";
import { IntegrityPanel } from "@/components/library/IntegrityPanel";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { RunProgress } from "@/components/ui/RunProgress";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useBackupRuns, useCancelBackup, useExportManifest, useProtection, useStartBackup } from "@/hooks/queries/useProtection";
import { plural } from "@/lib/format";
import { describeLastCheck, summarizeBackup } from "@/lib/protection-summary";
import { toast } from "@/lib/toast";

/** Is this project safe if a disk dies? Second copy, integrity check and hand-over manifest. */
export function ProjectProtection({ projectId, folders }: { projectId: string; folders: string[] }) {
  const { data: info } = useProtection(projectId);
  const { data: destinations = [] } = useDestinations(projectId);
  const { data: backups = [] } = useBackupRuns();
  const startBackup = useStartBackup();
  const cancelBackup = useCancelBackup();
  const manifest = useExportManifest();
  const [chosen, setChosen] = useState<string | null>(null);
  const [another, setAnother] = useState(false);

  const backup = backups.find((r) => r.project_id === projectId);
  // The disk that already holds everything cannot also hold the second copy.
  const targets = destinations.filter((d) => d.writable && !folders.every((f) => f.startsWith(`${d.path}/`)));
  const target = targets.some((d) => d.path === chosen) ? chosen : null;

  if (!info || info.total === 0) return null;
  const safe = info.protected === info.total;
  const verdict = backup && backup.status !== "running" ? summarizeBackup(backup) : null;
  const Shield = safe ? ShieldCheck : ShieldAlert;

  return (
    <Card className="flex flex-col gap-5">
      <div className="flex items-start gap-3">
        <Shield size={22} className={`mt-0.5 shrink-0 ${safe ? "text-success" : "text-warning"}`} />
        <div className="min-w-0">
          <h2 className="font-semibold">
            {safe
              ? "Tous les fichiers ont une deuxième copie"
              : info.protected === 0
                ? "Aucune deuxième copie"
                : `${info.protected} sur ${plural(info.total, "fichier")} avec une deuxième copie`}
          </h2>
          <p className="text-sm text-text-secondary">{describeLastCheck(info.last_check)}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-3">
          {backup?.status === "running" ? (
            <RunProgress
              label="Deuxième copie"
              run={backup}
              onStop={() => cancelBackup.mutate(backup.id)}
              stopping={cancelBackup.isPending || (cancelBackup.isSuccess && cancelBackup.variables === backup.id)}
            />
          ) : safe && !another ? (
            <>
              <h3 className="text-sm font-semibold">Deuxième copie</h3>
              <p className="text-sm text-text-secondary">Rien à faire. Tu peux en garder une de plus sur un autre disque.</p>
              <Button variant="secondary" className="w-fit" onClick={() => setAnother(true)}>
                <Copy size={15} /> Copier sur un autre disque
              </Button>
            </>
          ) : (
            <>
              <DiskChoice title="Deuxième copie" disks={targets} value={target} onChange={setChosen} adding={0}>
                {targets.length === 0 && (
                  <p className="text-sm text-text-secondary">Branche un autre disque pour mettre ce projet à l'abri.</p>
                )}
              </DiskChoice>
              {targets.length > 0 && (
                <Button
                  variant={safe ? "secondary" : "primary"}
                  className="w-fit"
                  disabled={!target || startBackup.isPending}
                  onClick={() => target && startBackup.mutate({ project_id: projectId, destination_root: target })}
                >
                  <Copy size={15} /> Copier ce qui manque
                </Button>
              )}
            </>
          )}
          {/* The headline already tells a success, and stays true when a later check finds damage. */}
          {verdict?.tone === "error" && <p className="text-sm text-warning [overflow-wrap:anywhere]">{verdict.text}</p>}
        </section>

        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-sm font-semibold">Contrôle des fichiers</h3>
          <IntegrityPanel projectId={projectId}>
            <Button
              variant="ghost"
              disabled={manifest.isPending}
              title="Écrit un manifeste ASC MHL et un relevé CSV dans le dossier du projet"
              onClick={() =>
                manifest.mutate(projectId, {
                  onSuccess: (r) => {
                    const left = r.offline + r.missing;
                    if (left > 0) toast.error(`Manifeste écrit sans ${plural(left, "fichier")} : disque débranché ou fichier introuvable`);
                    else toast.success("Manifeste écrit dans le dossier du projet");
                  },
                })
              }
            >
              {manifest.isPending ? <Loader2 size={15} className="animate-spin" /> : <FileCheck2 size={15} />} Exporter le manifeste
            </Button>
          </IntegrityPanel>
        </section>
      </div>
    </Card>
  );
}
