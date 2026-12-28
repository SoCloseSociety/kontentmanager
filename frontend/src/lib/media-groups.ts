import { plural } from "@/lib/format";

export type Dated = { size_bytes: number };
export type DayGroup<T> = { key: string; label: string; items: T[]; bytes: number };

const LONG_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** Local calendar day, the one used to name the folder on disk. */
export function dayKey(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function dayLabel(key: string, now = new Date()): string {
  if (!key) return "Date inconnue";
  if (key === dayKey(now)) return "Aujourd'hui";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key === dayKey(yesterday)) return "Hier";
  const [y, m, d] = key.split("-").map(Number);
  const text = LONG_DAY.format(new Date(y, m - 1, d));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Consecutive runs of the same day, in the order received. */
export function groupByDay<T extends Dated>(items: T[], dayOf: (item: T) => string, now = new Date()): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>();
  for (const item of items) {
    const key = dayOf(item);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, label: dayLabel(key, now), items: [], bytes: 0 }));
    group.items.push(item);
    group.bytes += item.size_bytes;
  }
  return [...groups.values()];
}

/** "3 vidéos, 12 photos": what is in there, without a chart. */
export function mixLabel(byKind: Record<string, number>): string {
  const photos = (byKind.photo ?? 0) + (byKind.raw ?? 0);
  const known = (byKind.video ?? 0) + photos + (byKind.audio ?? 0);
  const total = Object.values(byKind).reduce((n, v) => n + v, 0);
  return [
    byKind.video && plural(byKind.video, "vidéo"),
    photos && plural(photos, "photo"),
    byKind.audio && plural(byKind.audio, "son"),
    total > known && `${total - known} ${total - known > 1 ? "autres" : "autre"}`,
  ]
    .filter(Boolean)
    .join(", ");
}
