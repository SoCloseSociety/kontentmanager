import { HardDrive, Images, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";

import { FileTile, tileGrid } from "@/components/library/FileTile";
import { MediaPreview } from "@/components/library/MediaPreview";
import { Button, buttonClass } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Input";
import { PageHead } from "@/components/ui/PageHead";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useLibraryFiles, useLibraryStats } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { useDebounced } from "@/hooks/useDebounced";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";

const CATEGORIES = ["video", "photo", "raw", "audio", "sidecar", "other"];

export function Library() {
  const [projectId, setProjectId] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [preview, setPreview] = useState<FileRow | null>(null);
  const { data: projects = [] } = useProjects(true);

  const needle = useDebounced(search.trim());
  const { files, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId, category, search: needle });
  const { data: stats } = useLibraryStats(projectId);
  const filtered = !!(projectId || category || search);

  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Librairie">
        {stats ? `${plural(stats.count, "fichier")} · ${formatBytes(stats.total_bytes)}` : "Tous tes fichiers importés."}
      </PageHead>

      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Projet" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">Tous les projets</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </Select>
        <Chip on={!category} onClick={() => setCategory("")}>
          Tout <span className="font-mono text-text-secondary">{stats?.count ?? 0}</span>
        </Chip>
        {CATEGORIES.filter((c) => stats?.by_category[c] || category === c).map((c) => (
          <Chip key={c} on={category === c} onClick={() => setCategory(category === c ? "" : c)}>
            {kindLabel(c)} <span className="font-mono text-text-secondary">{stats?.by_category[c] ?? 0}</span>
          </Chip>
        ))}
        <label className="relative min-w-40 flex-1 basis-52">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input placeholder="Nom ou caméra" aria-label="Rechercher" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
        </label>
      </div>

      {isPending ? (
        <SkeletonGrid />
      ) : files.length === 0 ? (
        filtered ? (
          <EmptyState
            icon={Images}
            title="Rien ne correspond"
            hint="Essaie un autre mot, un autre type ou un autre projet."
            action={
              <Button variant="secondary" onClick={() => { setProjectId(""); setCategory(""); setSearch(""); }}>
                Effacer les filtres
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Images}
            title="Ta librairie est vide"
            hint="Tes vidéos, photos et sons apparaissent ici dès le premier import."
            action={<Link to="/cards" className={buttonClass("primary")}><HardDrive size={15} /> Voir les supports</Link>}
          />
        )
      ) : (
        <div className={tileGrid}>
          {files.map((f) => (
            <FileTile key={f.id} file={f} onOpen={() => setPreview(f)} />
          ))}
        </div>
      )}

      {hasNextPage && (
        <div className="flex justify-center">
          <Button variant="secondary" disabled={isFetchingNextPage} onClick={() => fetchNextPage()}>
            Charger plus
          </Button>
        </div>
      )}

      {preview && <MediaPreview file={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}
