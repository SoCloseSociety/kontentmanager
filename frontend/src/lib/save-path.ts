import type { Destination } from "@/lib/api-types";
import { formatBytes } from "@/lib/format";

export type PathPart = { label: string; hint: string; known: boolean };

type Draft = {
  client: string | null;
  project: string | null;
  /** Day keys of what is about to be copied. */
  days: string[];
};

/** Same cleaning as `formats.safe_component`: the folder on disk never has these characters. */
export function folderName(name: string): string {
  return name.replace(/[/\\:*?"<>|\x00-\x1f]/g, "").trim().replace(/^\.+|\.+$/g, "").trim().replace(/\s+/g, " ");
}

/** The folders an import creates, in order, like `_dest_folder` in the ingest service. The day is an
 *  estimate from the file date: the copy reads the shooting date inside each file. */
export function savePath({ client, project, days }: Draft): PathPart[] {
  const known = days.filter(Boolean).sort();
  const first = known[0];
  const last = known[known.length - 1];
  return [
    { label: client ? folderName(client) || "Sans client" : (project ? "Sans client" : "Client"), hint: "Client", known: !!project },
    { label: project ? folderName(project) || "Projet" : "Projet à choisir", hint: "Projet", known: !!project },
    {
      label: !first ? "Date de tournage" : first === last ? first : `${first} … ${last}`,
      hint: known.length > 1 ? `${known.length} dossiers, un par jour` : "Un dossier par jour",
      known: !!first,
    },
    { label: "Appareil", hint: "Reconnu à la copie", known: false },
  ];
}

/** The import refuses to start below this margin (DISK_MARGIN in the ingest service). */
const MARGIN = 1.05;

/** Bytes missing on the disk for this selection, 0 when it fits or when it cannot be told. */
export function missingSpace(disk: Destination | undefined, bytes: number): number {
  if (!disk || disk.free_bytes == null) return 0;
  return Math.max(0, bytes * MARGIN - disk.free_bytes);
}

export function diskName(disk: Destination): string {
  return disk.kind === "internal" ? "Ce Mac" : disk.label;
}

export function spaceWarning(disk: Destination | undefined, bytes: number, others: Destination[], what: string): string | null {
  const missing = missingSpace(disk, bytes);
  if (!disk || missing === 0) return null;
  const roomy = others.find((d) => d.writable && d.path !== disk.path && missingSpace(d, bytes) === 0);
  const way = roomy ? `Choisis plutôt ${diskName(roomy)}, il a la place.` : "Branche un disque externe plus grand, ou choisis moins de fichiers.";
  return `${what} ne tient pas sur ${disk.kind === "internal" ? "ce Mac" : disk.label} : il manque ${formatBytes(missing)}. ${way}`;
}
