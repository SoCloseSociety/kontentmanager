import type { InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { forwardRef } from "react";

import { cn } from "@/lib/cn";

export const fieldClass =
  "min-h-9 min-w-0 rounded-[10px] border border-border-default bg-bg-surface px-3 py-1.5 text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(fieldClass, "w-full", className)} {...props} />,
);
Input.displayName = "Input";

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(fieldClass, "max-w-full", className)} {...props} />;
}
