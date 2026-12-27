import type { BackupRun, CheckRun, ImportRun, Protection } from "@/lib/api-types";
import { plural } from "@/lib/format";

export type Verdict = { tone: "success" | "error" | "info"; text: string };

export const VERDICT_TONE: Record<Verdict["tone"], string> = {
  success: "text-success",
  error: "text-warning",
  info: "text-text-secondary",
};

export function describeLastCheck(last: Protection["last_check"]): string {
  if (!last) return "Jamais contrôlé depuis l'import.";
  const day = new Date(`${last.ended_at}Z`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
  const found = last.problems > 0 ? plural(last.problems, "problème") : "aucun problème";
  const offline = last.offline > 0 ? `, ${plural(last.offline, "fichier")} hors ligne` : "";
  return `Dernier contrôle complet le ${day} : ${found}${offline}.`;
}

export function summarizeBackup(run: BackupRun): Verdict {
  if (run.status === "running") return { tone: "info", text: "Deuxième copie en cours" };
  if (run.status === "failed") return { tone: "error", text: `Deuxième copie échouée : ${run.error ?? "voir l'Historique"}` };
  if (run.status === "cancelled") {
    return { tone: "error", text: `Deuxième copie arrêtée : ${plural(run.copied, "fichier")} déjà en sécurité.` };
  }
  if (run.failed > 0) {
    return { tone: "error", text: `Deuxième copie incomplète : ${plural(run.failed, "fichier")} en échec.` };
  }
  return {
    tone: "success",
    text: run.copied > 0 ? `Deuxième copie vérifiée : ${plural(run.copied, "fichier")}` : "Deuxième copie déjà à jour",
  };
}

/** The card may only be freed once the second copy the user asked for is complete. */
export function secondCopySettled(run: ImportRun): boolean {
  return run.backup === null || ("failed" in run.backup && run.backup.status === "done" && run.backup.failed === 0);
}

/** What a repair achieved, or null when none ran. */
export function summarizeRepair(run: Pick<CheckRun, "repair_status" | "repaired" | "unrepaired">): Verdict | null {
  if (run.repair_status !== "done") return null;
  const fixed = `${plural(run.repaired, "fichier")} récupéré${run.repaired > 1 ? "s" : ""}`;
  if (run.unrepaired === 0) return { tone: "success", text: `${fixed}. La version abîmée est gardée à côté.` };
  return { tone: "error", text: `${fixed}, ${run.unrepaired} sans deuxième copie saine.` };
}

export function summarizeCheck(run: Omit<CheckRun, "problems">): Verdict {
  if (run.status === "running") return { tone: "info", text: "Contrôle en cours" };
  if (run.status === "failed") return { tone: "error", text: "Contrôle interrompu par une erreur (voir l'Historique)" };
  if (run.status === "cancelled") return { tone: "info", text: `Contrôle arrêté après ${plural(run.done, "fichier")}` };
  const offline = run.offline > 0 ? ` ${plural(run.offline, "fichier")} sur un disque débranché, à revérifier.` : "";
  const parts = [
    run.corrupted > 0 && `${run.corrupted} abîmé${run.corrupted > 1 ? "s" : ""}`,
    run.missing > 0 && `${run.missing} introuvable${run.missing > 1 ? "s" : ""}`,
    run.unreadable > 0 && `${run.unreadable} illisible${run.unreadable > 1 ? "s" : ""}`,
  ].filter(Boolean);
  if (parts.length > 0) return { tone: "error", text: `Contrôle : ${parts.join(", ")}, ${run.ok} intacts.${offline}` };
  // Nothing was read at all: saying "intact" would be false comfort.
  if (run.ok === 0) return { tone: "info", text: offline.trim() || "Aucun fichier à contrôler" };
  return { tone: "success", text: `${plural(run.ok, "copie")} relue${run.ok > 1 ? "s" : ""}, intacte${run.ok > 1 ? "s" : ""}.${offline}` };
}
