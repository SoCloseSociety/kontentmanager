import type { ReactNode } from "react";

import { DiskIcon } from "@/components/ui/DiskIcon";
import { Gauge } from "@/components/ui/Gauge";
import type { Destination } from "@/lib/api-types";
import { formatBytes } from "@/lib/format";
import { diskName, missingSpace } from "@/lib/save-path";

type Props = {
  title: string;
  disks: Destination[];
  value: string | null;
  onChange: (path: string | null) => void;
  /** Size of the selection when known, to show what it would take on each disk. */
  adding: number;
  /** Label of the "no disk" choice; omitted when a disk is mandatory. */
  none?: string;
  children?: ReactNode;
};

export function DiskChoice({ title, disks, value, onChange, adding, none, children }: Props) {
  const row = "flex w-full min-w-0 flex-col gap-1.5 rounded-[10px] border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-45";
  const tone = (on: boolean) => (on ? "border-accent bg-accent/8" : "border-border-subtle bg-bg-surface hover:border-accent");
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      {none && (
        <button type="button" aria-pressed={!value} onClick={() => onChange(null)} className={`${row} ${tone(!value)}`}>
          {none}
        </button>
      )}
      {disks.map((d) => {
        const on = d.path === value;
        const short = missingSpace(d, adding) > 0;
        return (
          <button key={d.path} type="button" aria-pressed={on} disabled={!d.writable} onClick={() => onChange(d.path)} className={`${row} ${tone(on)}`}>
            <span className="flex min-w-0 items-center gap-2">
              <DiskIcon kind={d.kind} />
              <span className="min-w-0 flex-1 truncate">{diskName(d)}</span>
              <span className={`shrink-0 text-xs ${short ? "text-warning" : "text-text-secondary"}`}>
                {!d.writable ? "Lecture seule" : short ? "Trop petit" : `${formatBytes(d.free_bytes)} libres`}
              </span>
            </span>
            {d.is_backup_target && <span className="text-xs text-accent">Disque habituel de ce projet</span>}
            {d.writable && <Gauge free={d.free_bytes} total={d.total_bytes} adding={on ? adding : 0} />}
          </button>
        );
      })}
      {children}
    </fieldset>
  );
}
