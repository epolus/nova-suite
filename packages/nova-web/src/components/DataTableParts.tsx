/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useRef, useEffect } from 'react';
import { useTranslations } from 'use-intl';
import type { SortDir } from '../hooks/useListParams';
import { useSyncedState } from '../hooks/useSyncedState';
import type { DataColumnDef } from './DataTable';

export function ColumnFilterInput({
  columnKey,
  columnLabel,
  value,
  onChange,
}: {
  columnKey: string;
  columnLabel: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const tTable = useTranslations('common.table');
  const [local, setLocal] = useSyncedState(value);

  const apply = () => {
    if (local !== value) onChange(local);
  };

  return (
    <input
      type="text"
      name={`datatable-filter-${columnKey}`}
      aria-label={tTable('filterColumn', { label: columnLabel })}
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          apply();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      className="w-full rounded-sm border border-border bg-card px-2 py-1 text-xs text-foreground outline-hidden placeholder:text-muted-foreground focus:border-ring focus:ring-1 focus:ring-ring"
      placeholder={tTable('filterPlaceholder')}
    />
  );
}

export function SortIcon({ active, dir }: { active: boolean; dir?: SortDir }) {
  return (
    <svg className={`w-3.5 h-3.5 ${active ? 'text-indigo-600' : 'text-gray-300'}`} viewBox="0 0 14 14" fill="currentColor">
      {(!active || dir === 'asc') && (
        <path d="M7 2L11 7H3L7 2Z" opacity={active && dir === 'asc' ? 1 : 0.4} />
      )}
      {(!active || dir === 'desc') && (
        <path d="M7 12L3 7H11L7 12Z" opacity={active && dir === 'desc' ? 1 : 0.4} />
      )}
    </svg>
  );
}

export function ColumnPicker<T>({
  columns,
  visibleColumns,
  onChange,
}: {
  columns: DataColumnDef<T>[];
  visibleColumns: string[];
  onChange: (cols: string[]) => void;
}) {
  const tTable = useTranslations('common.table');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const toggle = (key: string) => {
    if (visibleColumns.includes(key)) {
      if (visibleColumns.length <= 1) return;
      onChange(visibleColumns.filter((k) => k !== key));
    } else {
      onChange([...visibleColumns, key]);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className="text-gray-400 hover:text-gray-600 p-0.5 rounded-sm"
        title={tTable('configureColumns')}
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-border bg-popover py-2 text-popover-foreground shadow-lg">
          <p className="px-3 pb-2 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">{tTable('visibleColumns')}</p>
          {columns.map((col) => (
            <label
              key={col.key}
              className="flex items-center gap-2 px-3 py-1.5 hover:bg-gray-50 cursor-pointer text-sm text-gray-700"
            >
              <input
                type="checkbox"
                name={`datatable-column-${col.key}`}
                aria-label={col.label}
                checked={visibleColumns.includes(col.key)}
                onChange={() => toggle(col.key)}
                className="rounded-sm border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              {col.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
