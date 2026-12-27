import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { Destination, ImportRun, PastImport, ScanSummary } from "@/lib/api-types";

export function useDestinations(projectId?: string | null) {
  return useQuery({
    queryKey: ["destinations", projectId ?? ""],
    queryFn: () => {
      const q = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
      return apiFetch<Destination[]>(`/api/ingest/destinations${q}`);
    },
    refetchInterval: 5000,
    // Picking a project only changes which disk is flagged: an empty list meanwhile would drop the choices made.
    placeholderData: keepPreviousData,
  });
}

export function useSetBackupTarget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { project_id: string; volume_uuid: string; volume_label: string | null }) =>
      apiFetch(`/api/projects/${payload.project_id}/backup-target`, {
        method: "PUT",
        body: JSON.stringify({ volume_uuid: payload.volume_uuid, volume_label: payload.volume_label }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["destinations"] }),
  });
}

/** Scan a card and score which project it belongs to (camera, dates, GPS). Costs a full card walk,
 *  so it only runs when asked and stays cached while the card is plugged in. */
export function useCardSuggestion(volumeUuid: string, enabled: boolean) {
  return useQuery({
    queryKey: ["card-suggestion", volumeUuid],
    enabled,
    staleTime: Infinity,
    retry: false,
    queryFn: () =>
      apiFetch<ScanSummary>("/api/ingest/scan", {
        method: "POST",
        body: JSON.stringify({ volume_uuid: volumeUuid }),
      }),
  });
}

const RUNS_KEY = ["import-runs"];

const isActive = (r: ImportRun) =>
  r.status === "running" || r.clear_status === "running" || r.backup?.status === "running";

/** Every import run of this session, newest first. Imports live on the backend, so any page can
 *  attach to one: leaving the card page and coming back does not lose the progress. */
export function useImportRuns() {
  return useQuery({
    queryKey: RUNS_KEY,
    queryFn: () => apiFetch<ImportRun[]>("/api/ingest/runs"),
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 600 : 5000),
  });
}

export function useImportHistory() {
  return useQuery({ queryKey: ["import-history"], queryFn: () => apiFetch<PastImport[]>("/api/ingest/history") });
}

export function useStartIngest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      volume_uuid: string;
      project_id: string;
      destination_root?: string | null;
      backup_root?: string | null;
      include_other?: boolean;
      subpaths?: string[];
    }) => apiFetch<ImportRun>("/api/ingest/start", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (run) => {
      qc.setQueryData<ImportRun[]>(RUNS_KEY, (old = []) => [run, ...old.filter((r) => r.id !== run.id)]);
      return qc.invalidateQueries({ queryKey: RUNS_KEY });
    },
  });
}

export function useCancelIngest() {
  return useMutation({
    mutationFn: (volume_uuid: string) =>
      apiFetch<{ cancelling: boolean }>("/api/ingest/cancel", {
        method: "POST",
        body: JSON.stringify({ volume_uuid }),
      }),
  });
}

/** Delete from the card what a finished run copied. Runs in the background, like the import. */
export function useClearImported() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) =>
      apiFetch<ImportRun>(`/api/ingest/runs/${runId}/clear-source`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RUNS_KEY }),
  });
}
