import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Cloud, CloudOff, FolderCog } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useCloudStatus, useEnableCloud } from "@/hooks/queries/useCloud";
import { apiFetch } from "@/lib/api";

type Privacy = {
  local_only: boolean;
  network_calls: string;
  telemetry: string;
  auto_update: string;
  paths: Record<string, string>;
  bundled_binaries: string[];
};

type AppSettings = {
  library_root: string;
  log_level: string;
  sound_enabled: boolean;
  haptic_enabled: boolean;
  check_updates_manually: boolean;
};

export function Settings() {
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiFetch<AppSettings>("/api/settings"),
  });
  const privacy = useQuery({
    queryKey: ["privacy"],
    queryFn: () => apiFetch<Privacy>("/api/settings/privacy"),
  });
  const cloud = useCloudStatus();
  const enableCloud = useEnableCloud();
  const qc = useQueryClient();

  const [libRoot, setLibRoot] = useState("");
  useEffect(() => {
    if (settings.data?.library_root) setLibRoot(settings.data.library_root);
  }, [settings.data?.library_root]);

  const saveLibRoot = useMutation({
    mutationFn: (library_root: string) =>
      apiFetch<AppSettings>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({ library_root }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      qc.invalidateQueries({ queryKey: ["privacy"] });
      qc.invalidateQueries({ queryKey: ["destinations"] });
    },
  });
  const dirty = !!settings.data && libRoot.trim() !== settings.data.library_root && libRoot.trim().length > 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Settings</h1>
        <p className="text-sm text-text-secondary">
          Tout est local. Aucune télémétrie. Aucune connexion sortante par défaut.
        </p>
      </header>

      <Card>
        <h2 className="mb-2 flex items-center gap-2 font-display text-lg font-semibold">
          <FolderCog size={18} className="text-violet-glow" /> Bibliotheque par defaut
        </h2>
        <p className="mb-3 text-sm text-text-secondary">
          Dossier ou les imports atterrissent par defaut (tu peux toujours choisir un disque externe a
          l'import). Le dossier est cree s'il n'existe pas.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={libRoot}
            onChange={(e) => setLibRoot(e.target.value)}
            className="min-w-72 flex-1 font-mono text-xs"
            placeholder="/Users/toi/Movies/KontentManager"
          />
          <Button disabled={!dirty || saveLibRoot.isPending} onClick={() => saveLibRoot.mutate(libRoot.trim())}>
            <Check size={14} /> Enregistrer
          </Button>
          {saveLibRoot.isSuccess && !dirty && <span className="text-xs text-emerald-400">Enregistre</span>}
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-display text-lg font-semibold">Données &amp; Privacy</h2>
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex items-center gap-2">
            <Badge tone={privacy.data?.local_only ? "success" : "warning"}>
              {privacy.data?.local_only ? "100% local" : "non-local"}
            </Badge>
            <Badge tone="default">Télémétrie : {privacy.data?.telemetry}</Badge>
            <Badge tone="default">Auto-update : {privacy.data?.auto_update}</Badge>
          </div>
          <div className="mt-2 text-xs text-text-secondary">
            Binaires bundlés : {privacy.data?.bundled_binaries?.join(", ")}
          </div>
          <div className="mt-2 flex flex-col gap-1 font-mono text-xs text-text-muted">
            {privacy.data?.paths &&
              Object.entries(privacy.data.paths).map(([k, v]) => (
                <div key={k}>
                  <span className="text-text-secondary">{k}:</span> {v}
                </div>
              ))}
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            {cloud.data?.enabled ? <Cloud size={18} className="text-cyan-glow" /> : <CloudOff size={18} className="text-text-muted" />}
            Cloud (optionnel)
          </h2>
          <button
            onClick={() => enableCloud.mutate(!cloud.data?.enabled)}
            className={`relative h-6 w-11 rounded-full transition-colors ${cloud.data?.enabled ? "bg-cyan-core" : "bg-bg-surface"}`}
            aria-label="Activer le cloud"
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${cloud.data?.enabled ? "translate-x-5" : "translate-x-0.5"}`}
            />
          </button>
        </div>
        <p className="text-sm text-text-secondary">
          Upload opt-in vers Google Drive / Dropbox / MEGA via rclone. Eteint par defaut : rien ne quitte
          le Mac tant que tu ne declenches pas un upload toi-meme.
        </p>
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex items-center gap-2">
            <Badge tone={cloud.data?.rclone_available ? "success" : "warning"}>
              {cloud.data?.rclone_available ? "rclone detecte" : "rclone non installe"}
            </Badge>
            {cloud.data?.enabled && cloud.data.remotes.length > 0 && (
              <span className="text-xs text-text-muted">
                Comptes : {cloud.data.remotes.join(" ")}
              </span>
            )}
          </div>
          {!cloud.data?.rclone_available && (
            <div className="rounded-lg border border-border-subtle bg-bg-void/40 p-3 font-mono text-xs text-text-muted">
              <div>1. brew install rclone</div>
              <div>2. rclone config (autorise ton Google Drive / Dropbox / MEGA dans le navigateur)</div>
              <div>3. Active le cloud ici, puis bouton "Cloud" sur un projet.</div>
            </div>
          )}
          {cloud.data?.enabled && cloud.data.rclone_available && cloud.data.remotes.length === 0 && (
            <div className="text-xs text-warning">
              Aucun compte configure. Lance <span className="font-mono">rclone config</span> pour en ajouter.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
