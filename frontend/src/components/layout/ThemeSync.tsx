import { useEffect } from "react";

import { useSettings } from "@/hooks/queries/useSettings";

/** Applies the saved theme, or follows macOS live when set to "system". */
export function ThemeSync() {
  const { data } = useSettings();
  const choice = data?.theme ?? "system";
  useEffect(() => {
    const light = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      document.documentElement.dataset.theme = choice === "system" ? (light.matches ? "light" : "dark") : choice;
    };
    apply();
    light.addEventListener("change", apply);
    return () => light.removeEventListener("change", apply);
  }, [choice]);
  return null;
}
