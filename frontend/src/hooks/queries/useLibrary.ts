import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { apiFetch } from "@/lib/api";
import type { FileRow, LibraryPlaces, LibraryStats, ProjectStats } from "@/lib/api-types";

const PAGE = 200;

export type LibrarySort = "import" | "capture";
export type LibraryFilter = { projectId?: string; category?: string; search?: string; sort?: LibrarySort };

/** Paged library listing. Pages are flattened, so callers just read `files`. */
export function useLibraryFiles({ projectId = "", category = "", search = "", sort = "import" }: LibraryFilter) {
  const query = useInfiniteQuery({
    queryKey: ["library", { projectId, category, search, sort }],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(PAGE), offset: String(pageParam), sort });
      if (projectId) params.set("project_id", projectId);
      if (category) params.set("category", category);
      if (search) params.set("search", search);
      return apiFetch<FileRow[]>(`/api/library/files?${params.toString()}`);
    },
    getNextPageParam: (last, pages) => (last.length === PAGE ? pages.length * PAGE : undefined),
    // Keep the grid on screen while a new filter loads instead of flashing an empty state.
    placeholderData: keepPreviousData,
  });
  const files = useMemo(() => query.data?.pages.flat() ?? [], [query.data]);
  return { ...query, files };
}

export function useLibraryStats(projectId = "") {
  return useQuery({
    queryKey: ["library-stats", { projectId }],
    queryFn: () =>
      apiFetch<LibraryStats>(`/api/library/stats${projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""}`),
  });
}

/** Folders holding the library, one per disk. */
export function useLibraryPlaces() {
  return useQuery({
    queryKey: ["library-stats", "places"],
    queryFn: () => apiFetch<LibraryPlaces>("/api/library/places"),
    // A disk can be plugged or pulled while the page is open.
    refetchInterval: 10_000,
  });
}

export function useOpenFolder() {
  return useMutation({
    mutationFn: (path: string) =>
      apiFetch<{ opened: string }>("/api/library/open-folder", { method: "POST", body: JSON.stringify({ path }) }),
  });
}

export function useProjectStats() {
  return useQuery({
    queryKey: ["library-stats", "projects"],
    queryFn: () => apiFetch<ProjectStats[]>("/api/library/projects"),
  });
}

export function useRevealFile() {
  return useMutation({
    mutationFn: (fileId: string) =>
      apiFetch<{ revealed: string }>("/api/library/reveal", {
        method: "POST",
        body: JSON.stringify({ file_id: fileId }),
      }),
  });
}

export function useReassignFiles() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { file_ids: string[]; project_id: string }) =>
      apiFetch<{ moved: number; skipped: number; failed: number }>("/api/library/reassign", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["library"] });
      qc.invalidateQueries({ queryKey: ["library-stats"] });
    },
  });
}
