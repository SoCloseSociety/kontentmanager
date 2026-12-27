import { Eraser, Loader2, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useClearImported } from "@/hooks/queries/useIngest";
import type { ImportRun } from "@/lib/api-types";
import { plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";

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
      className={`flex flex-col gap-3 text-sm ${summary.tone === "success" ? "border-success/30 bg-success/5" : "border-warning/30 bg-warning/5"}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">{summary.text}</span>
        <button onClick={onDismiss} aria-label="Fermer" className="text-text-muted hover:text-text-primary">
          <X size={16} />
        </button>
      </div>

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
          <Button variant="secondary" className="w-fit" onClick={() => setConfirming(true)}>
            <Eraser size={14} /> Libérer le support
          </Button>
        ))
      )}
    </Card>
  );
}
