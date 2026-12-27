import { HardDrive, Laptop } from "lucide-react";

export function DiskIcon({ kind, className }: { kind: "internal" | "external"; className?: string }) {
  const Icon = kind === "internal" ? Laptop : HardDrive;
  return <Icon size={16} className={className ?? "shrink-0 text-text-muted"} />;
}
