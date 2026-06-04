import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "@/lib/api";
import type { CompressionJob } from "@/lib/api-types";

export function useCompressionJobs() {
  return useQuery({
    queryKey: ["compression-jobs"],
    queryFn: () => apiFetch<CompressionJob[]>("/api/compression/jobs"),
    refetchInterval: 3000,
  });
}

export function useEnqueueCompression() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { file_id: string; preset: string }) =>
      apiFetch<{ job_id: string }>("/api/compression/video/h265", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["compression-jobs"] }),
  });
}

export function pendingJobCount(jobs: CompressionJob[]): number {
  return jobs.filter((j) => j.status === "queued" || j.status === "running").length;
}
