/* SPDX-License-Identifier: AGPL-3.0-only */
import type { LucideIcon } from 'lucide-react';
import { Inbox } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from './ui/utils';

export default function EmptyState({
  message,
  title,
  description,
  icon: Icon = Inbox,
  children,
  className,
  compact = false,
}: {
  message?: string;
  title?: string;
  description?: string;
  icon?: LucideIcon | null;
  children?: React.ReactNode;
  className?: string;
  compact?: boolean;
}) {
  const t = useTranslations('common.table');
  const resolvedTitle = title ?? message ?? t('noData');
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 text-center',
        compact ? 'py-8' : 'rounded-xl border border-dashed border-border bg-card/50 py-16',
        className,
      )}
    >
      {Icon ? (
        <div className="grid size-12 place-items-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="size-6" aria-hidden />
        </div>
      ) : null}
      <div className="grid gap-1">
        <h3 className="text-sm font-medium text-foreground">{resolvedTitle}</h3>
        {description ? <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}
