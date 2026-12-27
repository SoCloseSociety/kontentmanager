import { CircleCheck, Copy, Eraser, Loader2, TriangleAlert, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useClearImported } from "@/hooks/queries/useIngest";
import { useStartBackup } from "@/hooks/queries/useProtection";
import type { ImportRun } from "@/lib/api-types";
import { plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";
import { secondCopySettled, summarizeBackup } from "@/lib/protection-summary";

/** Outcome of the last import, plus the opt-in "free the card" step. Deleting needs two clicks and
 *  the backend re-verifies every file against its library copy before removing it. */
export function ImportResult({ run, onDismiss }: { run: ImportRun; onDismiss: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const clear = useClearImported();
  const summary = summarizeRun(run);
  const count = run.result?.verified_count ?? 0;
  const cleared = run.clear_result;

  return (
    <Card
      className={`flex flex-col gap-3 text-sm ${summary.tone === "success" ? "border-success/40" : "border-warning/40"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-start gap-2.5 font-semibold [overflow-wrap:anywhere]">
          {summary.tone === "success" ? <CircleCheck size={18} className="mt-px shrink-0 text-success" /> : <TriangleAlert size={18} className="mt-px shrink-0 text-warning" />}
          {summary.text}
        </span>
        <button onClick={onDismiss} aria-label="Fermer" className="text-text-muted hover:text-text-primary">
          <X size={16} />
        </button>
      </div>

      {run.backup && <SecondCopy run={run} backup={run.backup} />}

      {run.clear_status === "running" ? (
        <span className="flex items-center gap-2 text-text-secondary">
          <Loader2 size={14} className="animate-spin" /> Vérification puis libération du support...
        </span>
      ) : cleared ? (
        <span className="text-text-secondary">
          Support libéré : {plural(cleared.deleted, "fichier")} supprimés
          {cleared.skipped + cleared.failed > 0 &&
            `, ${cleared.skipped + cleared.failed} conservés par sécurité (copie non confirmée)`}
          .
        </span>
      ) : (
        summary.clean &&
        count > 0 &&
        secondCopySettled(run) &&
        (confirming ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 basis-60 grow text-text-secondary">
              Supprimer définitivement {plural(count, "fichier")} du support ? Chaque copie est revérifiée avant.
            </span>
            <Button variant="danger" disabled={clear.isPending} onClick={() => clear.mutate(run.id)}>
              Oui, supprimer
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Annuler
            </Button>
          </div>
        ) : (
          <Button className="w-fit" onClick={() => setConfirming(true)}>
            <Eraser size={14} /> Libérer le support
          </Button>
        ))
      )}
    </Card>
  );
}

function SecondCopy({ run, backup }: { run: ImportRun; backup: NonNullable<ImportRun["backup"]> }) {
  const retry = useStartBackup();
  if (backup.status === "waiting") return null;
  if (backup.status === "running") {
    return (
      <span className="flex flex-wrap items-center gap-2 text-text-secondary">
        <Loader2 size={14} className="shrink-0 animate-spin" />
        <span className="min-w-0">
          Deuxième copie en cours{backup.total > 0 && ` : ${backup.done}/${backup.total}`}. Elle part de la
          bibliothèque, le support n'est plus sollicité.
        </span>
      </span>
    );
  }
  const verdict =
    "failed" in backup
      ? summarizeBackup(backup)
      : { tone: "error" as const, text: `Deuxième copie non lancée : ${backup.error ?? "import échoué"}` };
  if (verdict.tone === "success") return <span className="text-text-secondary">{verdict.text}</span>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 grow basis-60 text-warning [overflow-wrap:anywhere]">
        {verdict.text} Le support reste intact.
      </span>
      {run.result && (
        <Button
          variant="secondary"
          disabled={retry.isPending}
          onClick={() => retry.mutate({ project_id: run.project_id, destination_root: backup.root })}
        >
          <Copy size={14} /> Réessayer
        </Button>
      )}
    </div>
  );
}
