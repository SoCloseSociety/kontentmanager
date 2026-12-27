import { Check, Minus, TriangleAlert } from "lucide-react";

import type { Step, StepState } from "@/lib/journey";

const DOT: Record<StepState, string> = {
  done: "border-success text-success",
  current: "border-accent bg-accent text-on-primary",
  todo: "border-border-default text-text-muted",
  error: "border-warning text-warning",
  skipped: "border-border-subtle text-text-muted",
};
const SAY: Record<StepState, string> = { done: "fait", current: "en cours", todo: "à venir", error: "à reprendre", skipped: "non demandé" };

/** The whole journey at a glance, so nobody frees a card before its copies are safe. */
export function ImportSteps({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex flex-wrap gap-x-1 gap-y-2" aria-label="Étapes de l'import">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="flex min-w-0 items-center gap-2 text-sm">
          {i > 0 && <span className="hidden h-px w-4 bg-border-default sm:block lg:w-8" />}
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs ${DOT[s.state]}`}>
            {s.state === "done" ? <Check size={13} /> : s.state === "error" ? <TriangleAlert size={12} /> : s.state === "skipped" ? <Minus size={12} /> : i + 1}
          </span>
          <span className={`pr-2 ${s.state === "current" ? "font-semibold" : "text-text-secondary"}`}>
            {s.label}
            <span className="sr-only"> : {SAY[s.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
