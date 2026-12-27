import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { Project } from "@/lib/api-types";

export type ProjectCreatePayload = {
  name: string;
  client_id?: string | null;
  color_hex?: string | null;
  description?: string | null;
};

export function useProjects(includeArchived = false, includeDeleted = false) {
  return useQuery({
    queryKey: ["projects", { includeArchived, includeDeleted }],
    queryFn: () =>
      apiFetch<Project[]>(
        `/api/projects?include_archived=${includeArchived}&include_deleted=${includeDeleted}`,
      ),
  });
}

export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & Partial<Pick<Project, "name" | "status" | "client_id" | "description">>) =>
      apiFetch<Project>(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["project", p.id] });
    },
  });
}

export function useProject(id: string | undefined) {
  return useQuery({
    queryKey: ["project", id],
    enabled: !!id,
    queryFn: () => apiFetch<Project>(`/api/projects/${id}`),
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: ProjectCreatePayload) =>
      apiFetch<Project>("/api/projects", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useSoftDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ deleted: boolean }>(`/api/projects/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      // Trashing or restoring a project also changes which cards look linked to it.
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["cards"] });
    },
  });
}

export function useRestoreProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ restored: boolean }>(`/api/projects/${id}/restore`, { method: "POST" }),
    onSuccess: () => {
      // Trashing or restoring a project also changes which cards look linked to it.
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["cards"] });
    },
  });
}
