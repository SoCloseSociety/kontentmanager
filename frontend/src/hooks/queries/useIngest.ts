import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { Destination, IngestResult, ScanSummary } from "@/lib/api-types";

export function useDestinations(projectId?: string | null) {
  return useQuery({
    queryKey: ["destinations", projectId ?? ""],
    queryFn: () => {
      const q = projectId ? `?project_id=${encodeURIComponent(projectId)}` : "";
      return apiFetch<Destination[]>(`/api/ingest/destinations${q}`);
    },
    refetchInterval: 5000,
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

export function useScanCard() {
  return useMutation({
    mutationFn: (volume_uuid: string) =>
      apiFetch<ScanSummary>("/api/ingest/scan", {
        method: "POST",
        body: JSON.stringify({ volume_uuid }),
      }),
  });
}

export function useRunIngest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      volume_uuid: string;
      project_id: string;
      destination_root?: string | null;
      include_other?: boolean;
      subpaths?: string[];
    }) =>
      apiFetch<IngestResult>("/api/ingest/run", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      // Refresh every view that reflects ingested state, including the browser's already-imported
      // flags and per-support summary, so the UI is consistent right after an import.
      for (const key of ["library", "library-stats", "browse", "gallery", "card-summary", "destinations"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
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

export function useClearSource() {
  return useMutation({
    mutationFn: (items: Array<{ source: string; content_hash: string }>) =>
      apiFetch<{ deleted: number; skipped: number; failed: number }>("/api/ingest/clear-source", {
        method: "POST",
        body: JSON.stringify({ items }),
      }),
  });
}
