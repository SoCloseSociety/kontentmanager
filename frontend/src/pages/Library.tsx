import { useQuery } from "@tanstack/react-query";
import { Images, Play } from "lucide-react";
import { useState } from "react";

import { MediaPreview } from "@/components/library/MediaPreview";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { useProjects } from "@/hooks/queries/useProjects";
import { apiFetch } from "@/lib/api";
import type { FileRow, LibraryStats } from "@/lib/api-types";

const CATEGORIES = ["video", "photo", "raw", "audio", "sidecar", "other"];

function formatBytes(n: number): string {
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} To`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)} Mo`;
  return `${(n / 1e3).toFixed(0)} Ko`;
}

export function Library() {
  const [projectId, setProjectId] = useState<string>("");
  const [category, setCategory] = useState<string>("");
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<FileRow | null>(null);
  const { data: projects = [] } = useProjects(true);

  const { data: files = [] } = useQuery({
    queryKey: ["library", { projectId, category, search }],
    queryFn: () => {
      const params = new URLSearchParams();
      if (projectId) params.set("project_id", projectId);
      if (category) params.set("category", category);
      if (search) params.set("search", search);
      return apiFetch<FileRow[]>(`/api/library/files?${params.toString()}`);
    },
  });

  const { data: stats } = useQuery({
    queryKey: ["library-stats", { projectId }],
    queryFn: () => {
      const params = new URLSearchParams();
      if (projectId) params.set("project_id", projectId);
      return apiFetch<LibraryStats>(`/api/library/stats?${params.toString()}`);
    },
  });

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Librairie</h1>
        <p className="text-sm text-text-secondary">
          {stats
            ? `${stats.count} fichiers · ${formatBytes(stats.total_bytes)}`
            : "Tous les fichiers ingérés. Filtre par projet, type ou mot-clé."}
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm"
        >
          <option value="">Tous les projets</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-sm"
        >
          <option value="">Tous types</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
              {stats?.by_category[c] ? ` (${stats.by_category[c]})` : ""}
            </option>
          ))}
        </select>
        <Input
          placeholder="Rechercher par nom ou caméra..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-48 flex-1"
        />
      </div>

      {files.length === 0 ? (
        <EmptyState
          icon={Images}
          title="Librairie vide pour ce filtre"
          hint="Importe des rushes depuis un support (menu Supports) ou change le projet / le type."
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {files.map((f) => {
            const playable = f.file_category === "video" || f.file_category === "audio";
            return (
              <button
                key={f.id}
                onClick={() => setPreview(f)}
                className="group relative overflow-hidden rounded-2xl border border-border-subtle bg-bg-surface p-3 text-left transition-colors hover:border-cyan-glow/60"
              >
                <div className="relative mb-2">
                  <img
                    src={`/api/thumbnails/${f.id}`}
                    alt={f.original_name}
                    className="h-32 w-full rounded-lg object-cover"
                    loading="lazy"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.opacity = "0.2";
                    }}
                  />
                  {playable && (
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                      <Play size={28} className="text-white drop-shadow" />
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-text-primary">{f.original_name}</div>
                <div className="mt-1 flex justify-between text-[10px] text-text-muted">
                  <span className="font-mono">{f.file_category}</span>
                  <span>{(f.size_bytes / (1024 * 1024)).toFixed(1)} MB</span>
                </div>
                {f.camera_model && (
                  <Badge tone="cyan" className="mt-1">{f.camera_model}</Badge>
                )}
              </button>
            );
          })}
        </div>
      )}

      {preview && <MediaPreview file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
