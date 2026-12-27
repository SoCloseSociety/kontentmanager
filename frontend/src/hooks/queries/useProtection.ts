import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { BackupRun, CheckRun, Protection } from "@/lib/api-types";

const BACKUPS_KEY = ["backup-runs"];
const CHECK_KEY = ["integrity-check"];

/** Without a project: the whole library. */
export function useProtection(projectId?: string) {
  return useQuery({
    queryKey: ["protection", projectId ?? ""],
    queryFn: () =>
      apiFetch<Protection>(`/api/library/protection${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  });
}

/** Second-copy runs of this session, newest first, whether an import or the project page asked. */
export function useBackupRuns() {
  return useQuery({
    queryKey: BACKUPS_KEY,
    queryFn: () => apiFetch<BackupRun[]>("/api/library/backup"),
    refetchInterval: (q) => (q.state.data?.some((r) => r.status === "running") ? 600 : 5000),
  });
}

export function useStartBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { project_id: string; destination_root: string }) =>
      apiFetch<BackupRun>("/api/library/backup", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: BACKUPS_KEY }),
        qc.invalidateQueries({ queryKey: ["import-runs"] }),
      ]),
  });
}

export function useCancelBackup() {
  return useMutation({
    mutationFn: (runId: string) => apiFetch(`/api/library/backup/${runId}/cancel`, { method: "POST" }),
  });
}

/** The current or last integrity check. There is only ever one, for a project or everything. */
export function useIntegrityCheck() {
  return useQuery({
    queryKey: CHECK_KEY,
    queryFn: () => apiFetch<CheckRun | null>("/api/library/check"),
    refetchInterval: (q) => (q.state.data?.status === "running" || q.state.data?.repair_status === "running" ? 600 : 5000),
  });
}

export function useStartCheck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string | null) =>
      apiFetch<CheckRun>("/api/library/check", { method: "POST", body: JSON.stringify({ project_id: projectId }) }),
    onSuccess: (run) => qc.setQueryData(CHECK_KEY, run),
  });
}

/** Bring the damaged library files back from their second copies. */
export function useRepair() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<CheckRun>("/api/library/check/repair", { method: "POST" }),
    onSuccess: (run) => qc.setQueryData(CHECK_KEY, run),
  });
}

export function useCancelCheck() {
  return useMutation({ mutationFn: () => apiFetch("/api/library/check/cancel", { method: "POST" }) });
}

export function useExportManifest() {
  return useMutation({
    mutationFn: (projectId: string) =>
      apiFetch<{ folders: string[]; added: number; offline: number; missing: number }>("/api/library/manifest", {
        method: "POST",
        body: JSON.stringify({ project_id: projectId }),
      }),
  });
}
