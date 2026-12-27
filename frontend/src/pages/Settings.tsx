import { Check, Cloud, FolderCog, Monitor, Moon, Palette, ShieldCheck, Sun, Wrench } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { IntegrityPanel } from "@/components/library/IntegrityPanel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Input } from "@/components/ui/Input";
import { PageHead } from "@/components/ui/PageHead";
import { Switch } from "@/components/ui/Switch";
import { useCloudStatus, useEnableCloud } from "@/hooks/queries/useCloud";
import { useProtection } from "@/hooks/queries/useProtection";
import { useMissingTools, usePrivacy, useSettings, useUpdateSettings } from "@/hooks/queries/useSettings";
import { describeLastCheck } from "@/lib/protection-summary";

const THEMES = [
  ["system", "Comme le Mac", Monitor],
  ["dark", "Sombre", Moon],
  ["light", "Clair", Sun],
] as const;

export function Settings() {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const saveRoot = useUpdateSettings();
  const { data: privacy } = usePrivacy();
  const missing = useMissingTools();
  const { data: protection } = useProtection();
  const cloud = useCloudStatus();
  const enableCloud = useEnableCloud();

  const [libRoot, setLibRoot] = useState("");
  useEffect(() => {
    if (settings?.library_root) setLibRoot(settings.library_root);
  }, [settings?.library_root]);
  const [showPaths, setShowPaths] = useState(false);
  const wanted = libRoot.trim();
  const dirty = !!settings && wanted !== settings.library_root && wanted.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHead title="Réglages">Tout reste sur ce Mac : aucun compte, aucune télémétrie, aucune connexion par défaut.</PageHead>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Section icon={<Palette size={18} />} title="Affichage et alertes">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Thème">
            {THEMES.map(([key, label, Icon]) => (
              <Chip key={key} on={settings?.theme === key} disabled={!settings} onClick={() => update.mutate({ theme: key })}>
                <Icon size={14} /> {label}
              </Chip>
            ))}
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="min-w-0 text-sm">
              Prévenir à la fin
              <span className="block text-text-secondary">Notification macOS après un import, une copie ou un contrôle de plus de 20 secondes.</span>
            </span>
            <Switch
              label="Notifications de fin"
              checked={settings?.notifications_enabled ?? false}
              disabled={!settings || update.isPending}
              onChange={(on) => update.mutate({ notifications_enabled: on })}
            />
          </div>
        </Section>

        <Section icon={<FolderCog size={18} />} title="Bibliothèque par défaut">
          <p className="text-sm text-text-secondary">Où vont les imports si tu ne choisis pas d'autre disque. Le dossier est créé au besoin.</p>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (dirty) saveRoot.mutate({ library_root: wanted });
            }}
          >
            <Input aria-label="Dossier de la bibliothèque" value={libRoot} onChange={(e) => setLibRoot(e.target.value)} className="flex-1 basis-52 font-mono text-xs" />
            <Button type="submit" variant={dirty ? "primary" : "secondary"} disabled={!dirty || saveRoot.isPending}>
              <Check size={15} /> {saveRoot.isSuccess && !dirty ? "Enregistré" : "Enregistrer"}
            </Button>
          </form>
        </Section>

        <Section id="integrite" icon={<ShieldCheck size={18} />} title="Santé de la bibliothèque">
          {protection && protection.total > 0 ? (
            <>
              <p className="text-sm text-text-secondary">
                {protection.protected} sur {protection.total} en double. {describeLastCheck(protection.last_check)}
              </p>
              <IntegrityPanel projectId={null} />
            </>
          ) : (
            <p className="text-sm text-text-secondary">Rien à contrôler avant ton premier import.</p>
          )}
        </Section>

        <Section id="outils" icon={<Wrench size={18} />} title="Outils et données">
          <div className="flex flex-wrap gap-2">
            {Object.entries(privacy?.tools ?? {}).map(([name, path]) => (
              <Badge key={name} tone={path ? "success" : name === "rclone" ? "default" : "warning"}>
                {name} {path ? "prêt" : name === "rclone" ? "facultatif" : "absent"}
              </Badge>
            ))}
          </div>
          {missing.length > 0 && (
            <p className="text-sm text-warning">
              Sans {missing.join(" et ")} : pas de vignettes vidéo, de métadonnées ou de compression. Dans le Terminal :{" "}
              <code className="font-mono text-xs">brew install {missing.join(" ")}</code>
            </p>
          )}
          <button onClick={() => setShowPaths((v) => !v)} aria-expanded={showPaths} className="w-fit text-sm text-accent hover:underline">
            {showPaths ? "Voir moins" : "Voir plus : où sont tes données"}
          </button>
          {showPaths && (
            <dl className="flex flex-col gap-1 font-mono text-xs text-text-muted [overflow-wrap:anywhere]">
              {Object.entries(privacy?.paths ?? {}).map(([k, v]) => (
                <div key={k}>
                  <dt className="inline text-text-secondary">{k} : </dt>
                  <dd className="inline">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </Section>

        <Section
          icon={<Cloud size={18} />}
          title="Cloud"
          action={
            <Switch
              label="Activer le cloud"
              checked={!!cloud.data?.enabled}
              disabled={!cloud.data || enableCloud.isPending}
              onChange={(on) => enableCloud.mutate(on)}
            />
          }
        >
          <p className="text-sm text-text-secondary">
            Facultatif et éteint par défaut. Rien ne quitte le Mac tant que tu ne lances pas un envoi depuis un projet.
          </p>
          {cloud.data?.enabled &&
            (!cloud.data.rclone_available ? (
              <ol className="list-inside list-decimal text-sm text-text-secondary [overflow-wrap:anywhere]">
                <li>Dans le Terminal : <code className="font-mono text-xs">brew install rclone</code></li>
                <li>Puis <code className="font-mono text-xs">rclone config</code> pour relier ton compte</li>
              </ol>
            ) : cloud.data.remotes.length === 0 ? (
              <p className="text-sm text-warning">
                Aucun compte relié. Dans le Terminal : <code className="font-mono text-xs">rclone config</code>
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {cloud.data.remotes.map((r) => (
                  <Badge key={r} tone="success">{r.replace(":", "")}</Badge>
                ))}
              </div>
            ))}
        </Section>
      </div>
    </div>
  );
}

function Section({ id, icon, title, action, children }: { id?: string; icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card id={id} className="flex scroll-mt-4 flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 font-semibold">
          <span className="shrink-0 text-accent">{icon}</span> {title}
        </h2>
        {action}
      </div>
      {children}
    </Card>
  );
}
