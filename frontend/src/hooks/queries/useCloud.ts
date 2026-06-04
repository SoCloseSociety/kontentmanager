import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";

export type CloudStatus = {
  enabled: boolean;
  rclone_available: boolean;
  remotes: string[];
};

export function useCloudStatus() {
  return useQuery({
    queryKey: ["cloud-status"],
    queryFn: () => apiFetch<CloudStatus>("/api/cloud/status"),
  });
}

export function useEnableCloud() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) =>
      apiFetch<{ enabled: boolean }>("/api/cloud/enable", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cloud-status"] });
      qc.invalidateQueries({ queryKey: ["privacy"] });
    },
  });
}

export function useUploadProject() {
  return useMutation({
    mutationFn: (payload: { project_id: string; remote: string }) =>
      apiFetch<{ started: boolean }>("/api/cloud/upload", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}
