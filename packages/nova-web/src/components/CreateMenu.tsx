/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslations } from 'use-intl';
import { useAuth } from '../context/AuthContext';
import { hasAnyRole, hasChangeRole, isFulfillerRole } from '../utils/roles';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export function CreateMenu() {
  const { user } = useAuth();
  const t = useTranslations('common.createMenu');
  const tIncidents = useTranslations('pages.incidents');
  const tProblems = useTranslations('pages.problems');
  const tChanges = useTranslations('pages.changes');
  const [open, setOpen] = useState(false);
  const roles = user?.roles;

  const items = [
    isFulfillerRole(roles) ? { to: '/incidents/new', label: tIncidents('newIncident') } : null,
    hasAnyRole(roles, ['admin', 'fulfiller', 'problem', 'problem_manager'])
      ? { to: '/problems/new', label: tProblems('newProblem') }
      : null,
    hasChangeRole(roles) ? { to: '/changes/new', label: tChanges('newChange') } : null,
  ].filter((item): item is { to: string; label: string } => item !== null);

  if (items.length === 0) return null;

  const primary = items[0]!;

  return (
    <div className="inline-flex items-center">
      <Link
        to={primary.to}
        className="inline-flex h-control items-center rounded-l-lg bg-primary px-2 sm:px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        aria-label={`+ ${t('label')}`}
      >
        <span aria-hidden="true">+</span>
        <span className="hidden sm:inline">&nbsp;{t('label')}</span>
      </Link>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="-ml-px inline-flex h-control w-8 items-center justify-center rounded-r-lg bg-primary text-primary-foreground hover:bg-primary/90"
            aria-label={t('more')}
            aria-expanded={open}
          >
            <svg className="h-3.5 w-3.5 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-48 p-1">
          {items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => setOpen(false)}
              className="block rounded-md px-3 py-2 text-sm text-foreground hover:bg-muted"
            >
              {item.label}
            </Link>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}
