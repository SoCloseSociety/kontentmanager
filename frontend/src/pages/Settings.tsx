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
  paths: Record<string, string>;
  tools: Record<string, string | null>;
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
  const [showPaths, setShowPaths] = useState(false);
  const missing = ["ffmpeg", "exiftool"].filter((t) => privacy.data && !privacy.data.tools[t]);
  const dirty = !!settings.data && libRoot.trim() !== settings.data.library_root && libRoot.trim().length > 0;

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl font-semibold">Réglages</h1>
        <p className="text-sm text-text-secondary">
          Tout est local. Aucune télémétrie. Aucune connexion sortante par défaut.
        </p>
      </header>

      <Card>
        <h2 className="mb-2 flex items-center gap-2 font-display text-lg font-semibold">
          <FolderCog size={18} className="text-violet-glow" /> Bibliothèque par défaut
        </h2>
        <p className="mb-3 text-sm text-text-secondary">
          Dossier où les imports atterrissent par défaut (tu peux toujours choisir un disque externe à
          l'import). Le dossier est créé s'il n'existe pas.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={libRoot}
            onChange={(e) => setLibRoot(e.target.value)}
            className="min-w-0 flex-1 basis-60 font-mono text-xs"
            placeholder="/Users/toi/Movies/KontentManager"
          />
          <Button disabled={!dirty || saveLibRoot.isPending} onClick={() => saveLibRoot.mutate(libRoot.trim())}>
            <Check size={14} /> Enregistrer
          </Button>
          {saveLibRoot.isSuccess && !dirty && <span className="text-xs text-emerald-400">Enregistré</span>}
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 font-display text-lg font-semibold">Données et vie privée</h2>
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={privacy.data?.local_only ? "success" : "warning"}>
              {privacy.data?.local_only ? "100% local" : "non-local"}
            </Badge>
            <Badge tone="default">Aucune télémétrie</Badge>
            <Badge tone="default">Aucune mise à jour automatique</Badge>
          </div>
          <div className="mt-2 text-xs text-text-secondary">
            Outils :{" "}
            {Object.entries(privacy.data?.tools ?? {}).map(([name, path]) => (
              <Badge key={name} tone={path ? "success" : name === "rclone" ? "default" : "warning"} className="mr-1">
                {name} {path ? "ok" : "absent"}
              </Badge>
            ))}
          </div>
          {missing.length > 0 && (
            <div className="text-xs text-warning">
              Sans {missing.join(" et ")}, pas de vignettes vidéo, de métadonnées ou de compression :{" "}
              <span className="font-mono">brew install ffmpeg exiftool</span>
            </div>
          )}
          <button
            onClick={() => setShowPaths((v) => !v)}
            className="mt-2 w-fit text-xs text-cyan-glow hover:underline"
          >
            {showPaths ? "Voir moins" : "Voir plus : où sont stockées tes données"}
          </button>
          {showPaths && (
            <div className="flex flex-col gap-1 font-mono text-xs text-text-muted [overflow-wrap:anywhere]">
              {Object.entries(privacy.data?.paths ?? {}).map(([k, v]) => (
                <div key={k}>
                  <span className="text-text-secondary">{k}:</span> {v}
                </div>
              ))}
            </div>
          )}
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
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${cloud.data?.enabled ? "bg-cyan-core" : "border border-border-default bg-bg-void"}`}
            role="switch"
            aria-checked={!!cloud.data?.enabled}
            aria-label="Activer le cloud"
          >
            <span
              className={`absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${cloud.data?.enabled ? "translate-x-5" : "translate-x-0.5"}`}
            />
          </button>
        </div>
        <p className="text-sm text-text-secondary">
          Envoi volontaire vers Google Drive / Dropbox / MEGA via rclone. Éteint par défaut : rien ne quitte
          le Mac tant que tu ne déclenches pas un envoi toi-même.
        </p>
        <div className="mt-3 flex flex-col gap-2 text-sm">
          <div className="flex items-center gap-2">
            <Badge tone={cloud.data?.rclone_available ? "success" : "warning"}>
              {cloud.data?.rclone_available ? "rclone détecté" : "rclone non installé"}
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
              Aucun compte configuré. Lance <span className="font-mono">rclone config</span> pour en ajouter.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
