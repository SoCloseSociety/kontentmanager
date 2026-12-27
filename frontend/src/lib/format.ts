/** Shared display helpers. Decimal units, like Finder. */
export function formatBytes(n: number | null | undefined): string {
  if (n == null) return "?";
  if (n >= 1e12) return `${(n / 1e12).toFixed(1)} To`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)} Mo`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} Ko`;
  return `${n} o`;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

const KINDS: Record<string, string> = {
  video: "Vidéo",
  photo: "Photo",
  raw: "RAW",
  audio: "Audio",
  sidecar: "Annexe",
  document: "Document",
  archive: "Archive",
  folder: "Dossier",
  other: "Autre",
};

export function kindLabel(kind: string | null | undefined): string {
  return KINDS[kind ?? "other"] ?? kind ?? "Autre";
}
