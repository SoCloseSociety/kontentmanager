import { Check, Cloud, CopyCheck, FolderCog, HardDrive, Monitor, Moon, Palette, Sun, Wrench } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { IntegrityPanel } from "@/components/library/IntegrityPanel";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { Gauge } from "@/components/ui/Gauge";
import { Input } from "@/components/ui/Input";
import { Showcase } from "@/components/ui/Showcase";
import { Switch } from "@/components/ui/Switch";
import { useCloudStatus, useEnableCloud } from "@/hooks/queries/useCloud";
import { useDestinations } from "@/hooks/queries/useIngest";
import { useIntegrityCheck, useProtection } from "@/hooks/queries/useProtection";
import { useMissingTools, usePrivacy, useSettings, useUpdateSettings } from "@/hooks/queries/useSettings";
import { formatBytes, plural } from "@/lib/format";
import { describeLastCheck } from "@/lib/protection-summary";

const THEMES = [
  ["system", "Comme le Mac", Monitor],
  ["dark", "Sombre", Moon],
  ["light", "Clair", Sun],
] as const;

const DATA: Record<string, string> = {
  config: "Réglages",
  database: "Base de données",
  thumbnails: "Vignettes",
  logs: "Journaux",
  library_root: "Librairie",
};

export function Settings() {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const saveRoot = useUpdateSettings();
  const { data: privacy } = usePrivacy();
  const missing = useMissingTools();
  const { data: protection } = useProtection();
  const { data: check } = useIntegrityCheck();
  const { data: destinations = [] } = useDestinations();
  const cloud = useCloudStatus();
  const enableCloud = useEnableCloud();

  const [libRoot, setLibRoot] = useState("");
  useEffect(() => {
    if (settings?.library_root) setLibRoot(settings.library_root);
  }, [settings?.library_root]);
  const [showPaths, setShowPaths] = useState(false);
  const wanted = libRoot.trim();
  const disk = destinations.find((d) => d.path === settings?.library_root);
  const bare = protection ? protection.total - protection.protected : 0;
  const dirty = !!settings && wanted !== settings.library_root && wanted.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <Showcase
        art={<ControlPanel on={[!!settings?.notifications_enabled, !!privacy && missing.length === 0, !!cloud.data?.enabled]} />}
        title="Réglages"
        actions={
          protection?.total === 0 && (
            <Link to="/cards" className={buttonClass("primary")}>
              <HardDrive size={15} /> Voir les supports
            </Link>
          )
        }
        aside={
          <div id="integrite" className="flex min-w-0 scroll-mt-4 flex-col gap-3">
            <h2 className="font-semibold">Santé de la librairie</h2>
            {!protection ? (
              <div className="h-24 animate-pulse rounded-[10px] bg-bg-surface" aria-busy="true" />
            ) : protection.total === 0 ? (
              <p className="text-sm text-text-secondary">Rien à contrôler avant ton premier import.</p>
            ) : (
              <>
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] border border-border-subtle bg-bg-surface px-3 py-2">
                  <CopyCheck size={16} className={`shrink-0 ${bare > 0 ? "text-warning" : "text-success"}`} />
                  <span className="min-w-0 flex-1 basis-36">
                    <span className="block text-sm font-semibold">
                      {bare > 0 ? `${protection.protected} sur ${plural(protection.total, "fichier")} en double` : "Tout est en double"}
                    </span>
                    <span className="block text-xs text-text-secondary">
                      {bare > 0 ? "Les autres sont perdus si leur disque lâche." : "Rien n'est perdu si un disque lâche."}
                    </span>
                  </span>
                  {bare > 0 && <Link to="/projects" className={buttonClass("secondary")}>Protéger</Link>}
                </div>
                <p className="text-sm text-text-secondary">
                  {describeLastCheck(protection.last_check)}
                  {!!protection.last_check?.problems && !check && " Relance-le pour voir les fichiers touchés et les réparer."}
                </p>
                <IntegrityPanel projectId={null} primary />
              </>
            )}
          </div>
        }
      >
        {cloud.data?.enabled ? "Sans compte ni télémétrie. Le cloud est activé." : "Tout reste sur ce Mac, sans compte ni télémétrie."}
      </Showcase>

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

        <Section icon={<FolderCog size={18} />} title="Dossier de la librairie">
          <p className="text-sm text-text-secondary">Où vont les imports si tu ne choisis pas d'autre disque. Si tu le changes, les fichiers déjà importés restent où ils sont.</p>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (dirty) saveRoot.mutate({ library_root: wanted });
            }}
          >
            <Input aria-label="Dossier de la librairie" value={libRoot} onChange={(e) => setLibRoot(e.target.value)} className="flex-1 basis-52 font-mono text-xs" />
            <Button type="submit" variant="secondary" disabled={!dirty || saveRoot.isPending}>
              <Check size={15} /> {saveRoot.isSuccess && !dirty ? "Enregistré" : "Enregistrer"}
            </Button>
          </form>
          {disk && (
            <div className="flex flex-col gap-1.5 text-xs text-text-secondary">
              <Gauge free={disk.free_bytes} total={disk.total_bytes} />
              {formatBytes(disk.free_bytes)} libres sur ce disque
            </div>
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
              Sans {missing.join(" et ")}, pas de vignettes vidéo, de métadonnées ou de compression. Dans le Terminal :{" "}
              <code className="select-all font-mono text-xs">brew install {missing.join(" ")}</code>
            </p>
          )}
          <button onClick={() => setShowPaths((v) => !v)} aria-expanded={showPaths} className="w-fit text-sm text-accent hover:underline">
            {showPaths ? "Voir moins" : "Voir plus : où sont tes données"}
          </button>
          {showPaths && (
            <dl className="flex flex-col gap-1 font-mono text-xs text-text-muted [overflow-wrap:anywhere]">
              {Object.entries(privacy?.paths ?? {}).map(([k, v]) => (
                <div key={k}>
                  <dt className="inline font-body text-text-secondary">{DATA[k] ?? k} : </dt>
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
  const { hash } = useLocation();
  return (
    // Reached by a link from elsewhere: the frame shows which section answers it.
    <Card id={id} className={`flex scroll-mt-4 flex-col gap-4 ${id && hash === `#${id}` ? "border-accent" : ""}`}>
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

/** The app's own control panel: each fader is a real setting, up when it is on. */
function ControlPanel({ on }: { on: boolean[] }) {
  return (
    <>
      <ellipse cx="70" cy="101" rx="50" ry="4" className="fill-black/50" />
      <rect x="22" y="10" width="96" height="86" rx="8" className="fill-bg-elevated stroke-accent" strokeWidth="2" />
      {on.map((up, i) => {
        const x = 44 + i * 26;
        return (
          <g key={x}>
            <circle cx={x} cy="22" r="3" className={up ? "fill-accent" : "fill-bg-hover"} />
            <rect x={x - 2} y="33" width="4" height="52" rx="2" className="fill-bg-hover" />
            {up && <rect x={x - 2} y="42" width="4" height="43" rx="2" className="fill-accent opacity-60" />}
            <rect x={x - 9} y={up ? 36 : 73} width="18" height="12" rx="3" className={`fill-bg-surface ${up ? "stroke-accent" : "stroke-text-muted"}`} strokeWidth="2" />
          </g>
        );
      })}
    </>
  );
}
