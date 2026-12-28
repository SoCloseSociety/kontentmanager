import { ShieldCheck, Wrench } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "@/components/ui/Button";
import { RunProgress } from "@/components/ui/RunProgress";
import { useCancelCheck, useIntegrityCheck, useRepair, useStartCheck } from "@/hooks/queries/useProtection";
import type { CheckProblem } from "@/lib/api-types";
import { plural } from "@/lib/format";
import { summarizeCheck, summarizeRepair, type Verdict, VERDICT_TONE } from "@/lib/protection-summary";

const STATE: Record<CheckProblem["state"], string> = {
  corrupted: "Abîmé",
  missing: "Introuvable",
  unreadable: "Illisible",
};

/** Read every file again, then bring damaged ones back from their second copy.
 *  `projectId` null covers the whole library. `primary` when checking is the main thing to do there. */
export function IntegrityPanel({ projectId, primary = false, children }: { projectId: string | null; primary?: boolean; children?: ReactNode }) {
  const { data: check } = useIntegrityCheck();
  const start = useStartCheck();
  const cancel = useCancelCheck();
  const repair = useRepair();
  const [details, setDetails] = useState(false);

  const mine = check?.project_id === projectId ? check : null;
  const busyElsewhere = !mine && (check?.status === "running" || check?.repair_status === "running");
  const problems = mine?.problems ?? [];
  const inLibrary = problems.filter((p) => p.where === "library").length;
  const repaired = mine ? summarizeRepair(mine) : null;
  const repairing = mine?.repair_status === "running";

  if (mine?.status === "running") {
    return (
      <RunProgress
        label="Contrôle"
        run={mine}
        onStop={() => cancel.mutate()}
        stopping={cancel.isPending || (cancel.isSuccess && cancel.submittedAt > start.submittedAt)}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3 text-sm">
      {mine && !repaired && <Line verdict={summarizeCheck(mine)} />}
      {repaired && <Line verdict={repaired} />}

      <div className="flex flex-wrap items-center gap-2">
        {inLibrary > 0 && (
          <Button disabled={repairing || repair.isPending || busyElsewhere} onClick={() => repair.mutate()}>
            <Wrench size={15} />
            {repairing ? "Réparation..." : repaired ? "Réessayer la réparation" : `Réparer ${plural(inLibrary, "fichier")}`}
          </Button>
        )}
        <Button
          variant={primary && inLibrary === 0 ? "primary" : "secondary"}
          disabled={busyElsewhere || repairing || start.isPending}
          title={busyElsewhere ? "Un autre contrôle est en cours" : "Relit chaque fichier et le compare à son empreinte d'import"}
          onClick={() => start.mutate(projectId)}
        >
          <ShieldCheck size={15} /> {mine ? "Contrôler à nouveau" : "Contrôler les fichiers"}
        </Button>
        {children}
      </div>

      {inLibrary > 0 && (
        <p className="text-text-secondary">
          La réparation reprend la deuxième copie, vérifiée avant. Le fichier abîmé reste à côté, renommé en .abime.
        </p>
      )}
      {problems.some((p) => p.where === "copy") && (
        <p className="text-text-secondary">Une deuxième copie est touchée : relance la deuxième copie du projet pour la refaire.</p>
      )}
      {problems.length > 0 && (
        <>
          <button onClick={() => setDetails((v) => !v)} aria-expanded={details} className="w-fit text-accent hover:underline">
            {details ? "Voir moins" : `Voir plus (${plural(problems.length, "fichier")})`}
          </button>
          {details && (
            <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
              {problems.map((p) => (
                <li key={p.path} className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="text-warning">{STATE[p.state]}</span> {p.name} ({p.where === "copy" ? "deuxième copie" : "librairie"})
                  <div className="font-mono text-xs text-text-muted">{p.path}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Line({ verdict }: { verdict: Verdict }) {
  return <p className={`[overflow-wrap:anywhere] ${VERDICT_TONE[verdict.tone]}`}>{verdict.text}</p>;
}
