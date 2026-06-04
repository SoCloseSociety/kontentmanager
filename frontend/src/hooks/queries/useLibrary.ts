import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { FileRow } from "@/lib/api-types";

export function useLibraryFiles(projectId?: string, category?: string) {
  return useQuery({
    queryKey: ["library", { projectId: projectId ?? "", category: category ?? "" }],
    queryFn: () => {
      const params = new URLSearchParams();
      if (projectId) params.set("project_id", projectId);
      if (category) params.set("category", category);
      params.set("limit", "500");
      return apiFetch<FileRow[]>(`/api/library/files?${params.toString()}`);
    },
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
