import type { ButtonHTMLAttributes } from "react";
import { forwardRef } from "react";

import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
};

const styles: Record<Variant, string> = {
  primary: "bg-text-primary text-on-primary font-semibold hover:opacity-90",
  secondary: "border-border-default bg-bg-surface text-text-primary hover:border-accent hover:bg-bg-hover",
  ghost: "text-text-secondary hover:bg-bg-hover hover:text-text-primary",
  danger: "border-danger/40 bg-danger/10 text-danger hover:bg-danger/20",
};

/** The look of a button, for links that act like one. */
export function buttonClass(variant: Variant = "primary", className?: string): string {
  return cn(
    "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-transparent px-3.5 py-1.5 text-sm font-medium transition-[background-color,border-color,opacity,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 [&>svg]:shrink-0",
    styles[variant],
    className,
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, ...props }, ref) => (
  <button ref={ref} className={buttonClass(variant, className)} {...props} />
));
Button.displayName = "Button";
