/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function RecordHeader({
  backTo,
  onBack,
  backLabel,
  eyebrow,
  number,
  title,
  meta,
  primary,
  secondary,
  icons,
  details,
}: {
  backTo?: string;
  onBack?: () => void;
  backLabel: string;
  eyebrow: string;
  number?: string | null;
  title: string;
  meta?: ReactNode;
  primary?: ReactNode;
  secondary?: ReactNode;
  icons?: ReactNode;
  details?: ReactNode;
}) {
  const backClass = 'text-sm font-medium text-muted-foreground hover:text-foreground';
  return (
    <header className="mb-6 flex flex-col gap-3 border-b border-border pb-4">
      <div>
        {backTo ? (
          <Link to={backTo} className={backClass}>{backLabel}</Link>
        ) : (
          <button type="button" onClick={onBack} className={backClass}>{backLabel}</button>
        )}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p>
          {number ? <p className="mt-1 font-mono text-sm text-muted-foreground">{number}</p> : null}
          <h1 className="mt-1 text-2xl font-semibold text-foreground">{title}</h1>
          {meta ? <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{meta}</div> : null}
        </div>
        {(secondary || primary || icons) && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {secondary}
            {primary}
            {icons}
          </div>
        )}
      </div>
      {details ? <div className="border-t border-border pt-4">{details}</div> : null}
    </header>
  );
}
