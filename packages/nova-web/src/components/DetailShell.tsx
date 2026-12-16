/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ReactNode } from 'react';
import { cn } from './ui/utils';

/**
 * Record layout. `lead` stays above the main column only, so the side
 * column lines up with `children` rather than with the lead.
 */
export function DetailShell({
  lead,
  aside,
  insights,
  children,
  className,
}: {
  lead?: ReactNode;
  aside: ReactNode;
  insights?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'grid items-start gap-6',
        insights
          ? 'lg:grid-cols-[minmax(0,1fr)_20rem_20rem] xl:grid-cols-[minmax(0,1fr)_24rem_20rem]'
          : 'lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_24rem]',
        className,
      )}
    >
      {lead ? <div className="min-w-0 lg:col-start-1">{lead}</div> : null}
      <div className="min-w-0 w-full lg:col-start-1">{children}</div>
      <aside
        className={cn(
          'min-w-0 w-full lg:col-start-2',
          lead ? 'lg:row-span-2 lg:row-start-2' : 'lg:row-start-1',
        )}
      >
        {aside}
      </aside>
      {insights ? (
        <div className={cn('min-w-0 w-full lg:col-start-3', lead ? 'lg:row-span-2 lg:row-start-2' : 'lg:row-start-1')}>
          {insights}
        </div>
      ) : null}
    </div>
  );
}
