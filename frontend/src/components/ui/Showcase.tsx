import type { ReactNode } from "react";

type Props = {
  /** A 140x110 SVG drawing of the page's object. */
  art: ReactNode;
  title: ReactNode;
  /** One or two short lines under the title. */
  children?: ReactNode;
  actions?: ReactNode;
  /** Right-hand panel: what the page needs you to know first. */
  aside?: ReactNode;
  footer?: ReactNode;
};

/** The head of every page: a living object, its name, what to do, and the key facts beside it.
 *  Stays dark in both themes. */
export function Showcase({ art, title, children, actions, aside, footer }: Props) {
  return (
    <section className="vitrine overflow-hidden rounded-[14px] border border-border-subtle">
      <div className={`grid gap-x-10 gap-y-6 p-4 sm:p-6 ${aside ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}>
        <div className={`flex min-w-0 gap-5 ${aside ? "flex-col justify-between" : "flex-wrap items-center justify-between"}`}>
          <div className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 ${aside ? "" : "flex-1 basis-64"}`}>
            <svg viewBox="0 0 140 110" className="h-20 w-24 shrink-0 sm:h-28 sm:w-36" fill="none" aria-hidden>
              {art}
            </svg>
            <div className="min-w-0 flex-1 basis-40">
              <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
              {children && <div className="text-sm text-text-secondary">{children}</div>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {aside && <div className="flex min-w-0 flex-col gap-3">{aside}</div>}
      </div>
      {footer && <div className="border-t border-border-subtle bg-bg-deep/80 px-4 py-3 sm:px-6">{footer}</div>}
    </section>
  );
}
