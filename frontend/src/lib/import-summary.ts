import type { ImportRun } from "@/lib/api-types";
import { plural } from "@/lib/format";

const STOPPED: Record<string, string> = {
  card_ejected: "le support a été débranché",
  destination_lost: "le disque de destination a été débranché",
  disk_full: "le disque de destination est plein",
};

export type ImportSummary = { tone: "success" | "error"; text: string; clean: boolean };

/** One sentence for the end of an import. `clean` means nothing is left to retry, so the selection
 *  can be cleared and the card offered for release. */
export function summarizeRun(run: ImportRun): ImportSummary {
  const r = run.result;
  if (run.status === "failed" || !r) {
    return { tone: "error", clean: false, text: run.error?.message ?? "Import échoué (voir l'Historique)" };
  }
  const copied = plural(r.persisted, "fichier");
  if (r.stopped_reason) {
    const why = STOPPED[r.stopped_reason] ?? r.stopped_reason;
    return { tone: "error", clean: false, text: `Import interrompu : ${why}. ${copied} déjà en sécurité.` };
  }
  if (r.cancelled) {
    return { tone: "error", clean: false, text: `Import annulé : ${copied} importés avant l'arrêt.` };
  }
  if (r.failed > 0) {
    return { tone: "error", clean: false, text: `${plural(r.failed, "échec")}, ${copied} importés. Relance pour réessayer.` };
  }
  const dupes = r.skipped_dupes > 0 ? `, ${r.skipped_dupes} déjà en bibliothèque` : "";
  return { tone: "success", clean: true, text: `Import terminé : ${copied}${dupes}` };
}
