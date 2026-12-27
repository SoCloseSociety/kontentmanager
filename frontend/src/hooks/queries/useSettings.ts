import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";

export type AppSettings = {
  library_root: string;
  notifications_enabled: boolean;
  theme: "system" | "dark" | "light";
};

type Privacy = {
  local_only: boolean;
  paths: Record<string, string>;
  tools: Record<string, string | null>;
};

export function useSettings() {
  return useQuery({ queryKey: ["settings"], queryFn: () => apiFetch<AppSettings>("/api/settings") });
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) =>
      apiFetch<AppSettings>("/api/settings", { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: (saved) => {
      qc.setQueryData(["settings"], saved);
      qc.invalidateQueries({ queryKey: ["privacy"] });
      qc.invalidateQueries({ queryKey: ["destinations"] });
    },
  });
}

export function usePrivacy() {
  return useQuery({ queryKey: ["privacy"], queryFn: () => apiFetch<Privacy>("/api/settings/privacy") });
}

/** Tools the app degrades without. rclone is not one of them: the cloud is optional. */
export function useMissingTools(): string[] {
  const { data } = usePrivacy();
  return data ? ["ffmpeg", "exiftool"].filter((t) => !data.tools[t]) : [];
}
