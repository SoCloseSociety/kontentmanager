import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { BrowseResult, Card, DetectResult, GalleryResult, KnownFiles, Mapping } from "@/lib/api-types";

export function useCardGallery(volumeUuid: string, path: string, enabled: boolean) {
  return useQuery({
    queryKey: ["gallery", volumeUuid, path],
    enabled,
    queryFn: () =>
      apiFetch<GalleryResult>(
        `/api/cards/${volumeUuid}/gallery?path=${encodeURIComponent(path)}&recursive=true`,
      ),
  });
}

export type CardSummary = {
  total_files: number;
  total_bytes: number;
  by_category: Record<string, number>;
};

export function useCardSummary(volumeUuid: string) {
  return useQuery({
    queryKey: ["card-summary", volumeUuid],
    // Scanning is a few seconds; cache aggressively so the dashboard does not rescan constantly.
    staleTime: 60_000,
    queryFn: () => apiFetch<CardSummary>(`/api/cards/${volumeUuid}/summary`),
  });
}

/** Under "card-summary" so the end of an import refreshes it too. */
export function useKnownFiles(volumeUuid: string) {
  return useQuery({
    queryKey: ["card-summary", volumeUuid, "known"],
    staleTime: 60_000,
    queryFn: () => apiFetch<KnownFiles>(`/api/cards/${volumeUuid}/imported`),
  });
}

export function useBrowseVolume(volumeUuid: string, path: string) {
  return useQuery({
    queryKey: ["browse", volumeUuid, path],
    queryFn: () =>
      apiFetch<BrowseResult>(
        `/api/cards/${volumeUuid}/browse?path=${encodeURIComponent(path)}`,
      ),
  });
}

export function useCards() {
  return useQuery({
    queryKey: ["cards"],
    queryFn: () => apiFetch<Card[]>("/api/cards"),
    refetchInterval: 4000,
  });
}

export function useMappings() {
  return useQuery({
    queryKey: ["card-mappings"],
    queryFn: () => apiFetch<Mapping[]>("/api/cards/mappings"),
  });
}

export function useDetectCard(volumeUuid: string | null) {
  return useQuery({
    queryKey: ["detect", volumeUuid],
    enabled: !!volumeUuid,
    queryFn: () => apiFetch<DetectResult>(`/api/cards/${volumeUuid}/detect`, { method: "POST" }),
  });
}

export function useEjectCard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (volumeUuid: string) =>
      apiFetch<{ ejected: boolean }>(`/api/cards/${volumeUuid}/eject`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["cards"] }),
  });
}

export function useUpsertMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { volume_uuid: string; project_id: string; notes?: string }) =>
      apiFetch<Mapping>("/api/cards/mappings", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cards"] });
      qc.invalidateQueries({ queryKey: ["card-mappings"] });
    },
  });
}

export function useDeleteMapping() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (volumeUuid: string) =>
      apiFetch<{ deleted: boolean }>(`/api/cards/mappings/${volumeUuid}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cards"] });
      qc.invalidateQueries({ queryKey: ["card-mappings"] });
    },
  });
}
