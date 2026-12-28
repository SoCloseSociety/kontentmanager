import type { Card, Destination, ImportRun, ProjectStats, Protection } from "@/lib/api-types";
import { formatBytes, plural } from "@/lib/format";
import { summarizeRun } from "@/lib/import-summary";
import { secondCopySettled } from "@/lib/protection-summary";

export type StepState = "done" | "current" | "todo" | "error" | "skipped";
export type Step = { label: string; state: StepState };

/** Where the user stands between plugging a card and putting it back in the camera, safely empty. */
export function importSteps(run: ImportRun | undefined, draft: { chosen: boolean; ready: boolean }): Step[] {
  // A new selection starts a new journey, whatever the previous import became.
  if (!run || (draft.chosen && run.status !== "running")) {
    return [
      { label: "Choisir", state: draft.chosen ? "done" : "current" },
      { label: "Destination", state: draft.ready ? "done" : draft.chosen ? "current" : "todo" },
      { label: "Copie vérifiée", state: draft.ready ? "current" : "todo" },
      { label: "Deuxième copie", state: "todo" },
      { label: "Libérer", state: "todo" },
    ];
  }
  const running = run.status === "running";
  const clean = !running && summarizeRun(run).clean;
  const settled = secondCopySettled(run);
  const copy: StepState = running ? "current" : clean ? "done" : "error";
  let second: StepState = "todo";
  if (!run.backup) second = "skipped";
  else if (settled) second = "done";
  else if (run.backup.status === "running") second = "current";
  else if (!running && run.backup.status !== "waiting") second = "error";
  const free: StepState = run.clear_result ? "done" : clean && settled ? "current" : "todo";
  return [
    { label: "Choisir", state: "done" },
    { label: "Destination", state: "done" },
    { label: "Copie vérifiée", state: copy },
    { label: "Deuxième copie", state: second },
    { label: "Libérer", state: free },
  ];
}

export type Task = { id: string; tone: "info" | "warning"; title: string; detail: string; action: string; to: string };

type Situation = {
  cards: Card[];
  runs: ImportRun[];
  projects: Array<{ id: string; name: string }>;
  stats: ProjectStats[];
  protection: Protection | undefined;
  destinations: Destination[];
  missingTools: string[];
  now: number;
};

const CHECK_EVERY_DAYS = 90;
const LOW_SPACE = 0.1;

/** What deserves attention now, most useful first. The first one becomes the main button of the home page. */
export function nextTasks(s: Situation): Task[] {
  const tasks: Task[] = [];
  const storage = new Set(s.destinations.filter((d) => d.has_library).map((d) => d.volume_uuid));
  for (const card of s.cards) {
    const run = s.runs.find((r) => r.volume_uuid === card.volume_uuid);
    const name = card.volume_name ?? "ce support";
    const to = `/cards/${card.volume_uuid}`;
    if (run?.status === "running") {
      tasks.push({ id: `run-${run.id}`, tone: "info", title: `Import de ${name} en cours`, detail: "Tu peux changer de page, il continue.", action: "Suivre", to });
    } else if (run && !run.clear_result && summarizeRun(run).clean) {
      // An import that brought nothing new still leaves nothing to browse for.
      if (run.backup && !secondCopySettled(run)) {
        const busy = run.backup.status === "running" || run.backup.status === "waiting";
        tasks.push({
          id: `backup-${run.id}`,
          tone: busy ? "info" : "warning",
          title: busy ? `Deuxième copie de ${name} en cours` : `Deuxième copie de ${name} à relancer`,
          detail: "Le support reste intact tant qu'elle n'est pas complète.",
          action: "Voir",
          to,
        });
      } else if (run.result && run.result.verified_count > 0) {
        tasks.push({ id: `clear-${run.id}`, tone: "info", title: `${name} est copié et vérifié`, detail: "Éjecte-le, ou libère-le pour le prochain tournage.", action: "Terminer", to });
      }
    } else if (run ? !run.clear_result : !storage.has(card.volume_uuid)) {
      const retry = run && !summarizeRun(run).clean;
      tasks.push({
        id: `import-${card.volume_uuid}`,
        tone: retry ? "warning" : "info",
        title: retry ? `L'import de ${name} est incomplet` : `Importer ${name}`,
        detail: retry ? "Relance : ce qui est déjà copié sera sauté." : "Regarde ce qu'il contient, choisis, copie.",
        action: retry ? "Reprendre" : "Parcourir et importer",
        to,
      });
    }
  }

  // Something to fix on a card comes before a fresh import.
  tasks.sort((a, b) => Number(b.tone === "warning") - Number(a.tone === "warning"));

  const exposed = s.stats
    .map((p) => ({ ...p, bare: p.files - p.protected, name: s.projects.find((x) => x.id === p.project_id)?.name }))
    .filter((p) => p.name && p.bare > 0)
    .sort((a, b) => b.bare - a.bare);
  const worst = exposed[0];
  if (worst) {
    const more = exposed.length > 1 ? ` Même chose pour ${plural(exposed.length - 1, "autre projet").replace("autre projets", "autres projets")}.` : "";
    tasks.push({
      id: "protect",
      tone: "warning",
      title: `${worst.name} : ${plural(worst.bare, "fichier")} en un seul exemplaire`,
      detail: `Un disque qui lâche et ils sont perdus.${more}`,
      action: "Protéger",
      to: `/projects/${worst.project_id}`,
    });
  }

  if (s.protection && s.protection.total > 0) {
    const last = s.protection.last_check;
    const days = last ? (s.now - Date.parse(`${last.ended_at}Z`)) / 86_400_000 : Infinity;
    if (last && last.problems > 0) {
      tasks.push({ id: "problems", tone: "warning", title: `${plural(last.problems, "problème")} au dernier contrôle`, detail: "Regarde les fichiers touchés et répare-les.", action: "Voir", to: "/settings#integrite" });
    } else if (days > CHECK_EVERY_DAYS) {
      tasks.push({
        id: "check",
        tone: "info",
        title: last ? "Contrôle de la librairie à refaire" : "Librairie jamais contrôlée",
        detail: "Relire les fichiers repère un disque qui s'abîme avant qu'il soit trop tard.",
        action: "Contrôler",
        to: "/settings#integrite",
      });
    }
  }

  const internal = s.destinations.find((d) => d.kind === "internal");
  if (internal?.free_bytes != null && internal.total_bytes && internal.free_bytes / internal.total_bytes < LOW_SPACE) {
    tasks.push({
      id: "space",
      tone: "warning",
      title: `Plus que ${formatBytes(internal.free_bytes)} sur ce Mac`,
      // Nothing imported yet means nothing to compress.
      detail: s.protection?.total ? "Importe vers un disque externe, ou compresse des vidéos déjà montées." : "Importe plutôt vers un disque externe.",
      action: s.protection?.total ? "Compresser" : "Voir les supports",
      to: s.protection?.total ? "/compression" : "/cards",
    });
  }
  if (s.missingTools.length > 0) {
    tasks.push({ id: "tools", tone: "warning", title: `${s.missingTools.join(" et ")} à installer`, detail: "Sans eux : pas de vignettes vidéo, de métadonnées ou de compression.", action: "Voir comment", to: "/settings#outils" });
  }
  if (s.projects.length === 0) {
    tasks.push({ id: "project", tone: "info", title: "Créer ton premier projet", detail: "Les imports s'y rangent par date et par appareil.", action: "Créer", to: "/projects?new=1" });
  }
  return tasks;
}
