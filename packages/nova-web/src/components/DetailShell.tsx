/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReactNode } from 'react';
import { cn } from './ui/utils';

/**
 * Record layout: the incident, then the properties rail, then an optional
 * insights column. Columns sit side by side from the lg breakpoint and stack
 * below it. Insights are last so opening them does not push the record or
 * the properties.
 */
export function DetailShell({
  aside,
  insights,
  children,
  className,
}: {
  aside: ReactNode;
  insights?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-start gap-6 lg:flex-row', className)}>
      <div className="min-w-0 w-full flex-1">{children}</div>
      <aside className="min-w-0 w-full lg:w-80 lg:shrink-0 xl:w-96">{aside}</aside>
      {insights ? <div className="min-w-0 w-full lg:w-80 lg:shrink-0">{insights}</div> : null}
    </div>
  );
}
