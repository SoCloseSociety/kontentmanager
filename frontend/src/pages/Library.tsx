import { ChevronRight, HardDrive, Images, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { SavePath } from "@/components/cards/SavePath";
import { Drive } from "@/components/home/OffloadScene";
import { DayHeading } from "@/components/library/DayHeading";
import { FileTile } from "@/components/library/FileTile";
import { LibraryPlaces } from "@/components/library/LibraryPlaces";
import { tileGrid } from "@/components/library/MediaTile";
import { MediaPreview } from "@/components/library/MediaPreview";
import { Button, buttonClass } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input, Select } from "@/components/ui/Input";
import { SkeletonGrid } from "@/components/ui/SkeletonGrid";
import { useCards } from "@/hooks/queries/useCards";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useLibraryFiles, useLibraryPlaces, useLibraryStats, type LibrarySort } from "@/hooks/queries/useLibrary";
import { useProjects } from "@/hooks/queries/useProjects";
import { useDebounced } from "@/hooks/useDebounced";
import type { FileRow } from "@/lib/api-types";
import { formatBytes, kindLabel, plural } from "@/lib/format";
import { dayKey, groupByDay, mixLabel } from "@/lib/media-groups";
import { savePath } from "@/lib/save-path";

const CATEGORIES = ["video", "photo", "raw", "audio", "sidecar", "other"];

// Import times are stored in UTC without a suffix; capture times are already the camera's own clock.
const importDay = (f: FileRow) => dayKey(new Date(`${f.ingested_at}Z`));
const captureDay = (f: FileRow) => f.capture_date?.slice(0, 10) ?? importDay(f);

export function Library() {
  const [projectId, setProjectId] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<LibrarySort>("capture");
  const [preview, setPreview] = useState<FileRow | null>(null);
  const { data: projects = [] } = useProjects(true);

  const needle = useDebounced(search.trim());
  const { files, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useLibraryFiles({ projectId, category, search: needle, sort });
  const { data: stats } = useLibraryStats(projectId);
  const { data: whole } = useLibraryStats();
  const { data: where } = useLibraryPlaces();
  const { data: destinations = [] } = useDestinations(null);
  const { data: cards = [] } = useCards();
  const home = destinations.find((d) => d.kind === "internal");
  const used = home?.free_bytes != null && home.total_bytes ? (1 - home.free_bytes / home.total_bytes) * 100 : 0;
  const days = useMemo(() => groupByDay(files, sort === "capture" ? captureDay : importDay), [files, sort]);
  const empty = whole?.count === 0;
  const filtered = !!(projectId || category || search);

  return (
    <div className="flex flex-col gap-6">
      <section className="vitrine grid gap-x-10 gap-y-6 rounded-[14px] border border-border-subtle p-4 sm:p-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <svg viewBox="0 0 140 110" className="h-20 w-24 shrink-0 sm:h-28 sm:w-36" fill="none" aria-hidden>
              <Drive state={empty ? "off" : "on"} level={used} />
            </svg>
            <div className="min-w-0 flex-1 basis-40">
              <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">Librairie</h1>
              <p className="text-sm text-text-secondary">
                {!whole ? "Tous tes fichiers importés." : empty ? "Encore vide." : `${plural(whole.count, "fichier")} · ${formatBytes(whole.total_bytes)}`}
                {whole && !empty && <span className="block">{mixLabel(whole.by_category)}</span>}
              </p>
            </div>
          </div>
          <Link to="/cards" className={buttonClass("primary", "w-fit")}>
            <HardDrive size={15} /> {empty ? "Voir les supports" : "Importer"}
          </Link>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div>
            <h2 className="font-semibold">{empty ? "Où iront tes fichiers" : "Où sont tes fichiers"}</h2>
            <p className="text-sm text-text-secondary">
              {empty
                ? "Chaque import crée ces dossiers, sur ce Mac ou sur le disque externe de ton choix."
                : "De vrais dossiers, rangés par client, projet, jour et appareil."}
            </p>
          </div>
          {empty ? (
            home && <SavePath disk={home} parts={savePath({ client: null, project: null, days: [] })} adding={0} warning={null} />
          ) : (
            where && <LibraryPlaces places={where.places} />
          )}
        </div>
      </section>

      {!empty && (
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
        <Select aria-label="Trier" value={sort} onChange={(e) => setSort(e.target.value as LibrarySort)}>
          <option value="capture">Par jour de tournage</option>
          <option value="import">Par jour d'import</option>
        </Select>
      </div>
      )}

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
        ) : cards.length > 0 ? (
          <section className="flex flex-col gap-3">
            <h2 className="font-semibold">Prêts à importer</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,270px),1fr))] gap-3">
              {cards.map((c) => (
                <Link key={c.volume_uuid} to={`/cards/${c.volume_uuid}`} className="flex min-w-0 items-center gap-3 rounded-[14px] border border-border-subtle bg-bg-deep p-4 transition-colors hover:border-accent">
                  <HardDrive size={18} className="shrink-0 text-accent" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{c.volume_name ?? "Support"}</span>
                    <span className="block text-sm text-text-secondary">{c.size_bytes ? formatBytes(c.size_bytes) : "Voir le contenu"}</span>
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-text-muted" />
                </Link>
              ))}
            </div>
          </section>
        ) : (
          <EmptyState
            icon={Images}
            title="Aucun support branché"
            hint="Branche une carte, une clé ou un SSD : tes vidéos, photos et sons apparaissent ici dès le premier import."
          />
        )
      ) : (
        days.map((g, i) => (
          <section key={g.key} className="flex flex-col gap-2">
            {/* The last day may continue on the next page: do not announce a total we do not have. */}
            <DayHeading label={g.label} count={g.items.length} bytes={g.bytes} partial={hasNextPage && i === days.length - 1} />
            <div className={tileGrid}>
              {g.items.map((f) => (
                <FileTile key={f.id} file={f} onOpen={() => setPreview(f)} />
              ))}
            </div>
          </section>
        ))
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
