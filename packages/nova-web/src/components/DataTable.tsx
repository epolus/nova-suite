/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useRef, useEffect, useMemo, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import Card from './Card';
import EmptyState from './EmptyState';
import type { SortDir } from '../hooks/useListParams';
import { ColumnFilterInput, ColumnPicker, SortIcon } from './DataTableParts';

// ─── Types ───

export interface DataColumnDef<T> {
  key: string;
  label: string;
  render: (item: T) => ReactNode;
  sortable?: boolean;
  filterable?: boolean;
  defaultVisible?: boolean;
  className?: string;
}

interface DataTableProps<T extends { id: string }> {
  columns: DataColumnDef<T>[];
  data: T[];
  visibleColumns: string[];
  onColumnsChange: (cols: string[]) => void;
  sortKey: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
  columnFilters?: Record<string, string>;
  onColumnFilter?: (col: string, value: string) => void;
  emptyMessage?: string;
  onRowClick?: (item: T) => void;
  rowActions?: (item: T) => ReactNode;
  pagination?: {
    page: number;
    pages: number;
    total: number;
    onPageChange: (page: number) => void;
    pageSize?: number;
    pageSizeOptions?: number[];
    onPageSizeChange?: (size: number) => void;
  };
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
}

// ─── Component ───

export default function DataTable<T extends { id: string }>({
  columns,
  data,
  visibleColumns,
  onColumnsChange,
  sortKey,
  sortDir,
  onSort,
  columnFilters,
  onColumnFilter,
  emptyMessage,
  onRowClick,
  rowActions,
  pagination,
  selectable,
  selectedIds = [],
  onSelectionChange,
}: DataTableProps<T>) {
  const tTable = useTranslations('common.table');
  const resolvedEmptyMessage = emptyMessage ?? tTable('noData');
  const visible = visibleColumns
    .map((key) => columns.find((c) => c.key === key))
    .filter(Boolean) as DataColumnDef<T>[];

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const selectAllRef = useRef<HTMLInputElement>(null);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected = selectable && data.length > 0 && data.every((item) => selectedSet.has(item.id));
  const someSelected = selectable && !allSelected && data.some((item) => selectedSet.has(item.id));
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = !!someSelected;
  }, [someSelected]);
  const toggleAll = () => {
    if (!onSelectionChange) return;
    if (allSelected) onSelectionChange([]);
    else onSelectionChange(data.map((item) => item.id));
  };
  const toggleRow = (id: string) => {
    if (!onSelectionChange) return;
    if (selectedSet.has(id)) onSelectionChange(selectedIds.filter((x) => x !== id));
    else onSelectionChange([...selectedIds, id]);
  };

  const handleDragStart = (idx: number) => {
    setDragIdx(idx);
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setDragOverIdx(null);
      return;
    }
    const newOrder = [...visibleColumns];
    const item = newOrder[dragIdx]!;
    newOrder.splice(dragIdx, 1);
    newOrder.splice(targetIdx, 0, item);
    onColumnsChange(newOrder);
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const hasColumnFilters = onColumnFilter && visible.some((c) => c.filterable !== false);

  return (
    <Card padding={false}>
      {data.length === 0 && !hasColumnFilters ? (
        <EmptyState message={resolvedEmptyMessage} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              {/* Header row */}
              <tr className="border-b border-gray-100 text-left">
                {selectable && (
                  <th className="pl-4 pr-2 py-3 w-10" onClick={(e) => e.stopPropagation()}>
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      name="datatable-select-all"
                      aria-label={tTable('selectAll')}
                      checked={!!allSelected}
                      onChange={toggleAll}
                      className="rounded-sm border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                  </th>
                )}
                {visible.map((col, idx) => (
                  <th
                    key={col.key}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={handleDragEnd}
                    className={`px-6 py-3 font-medium text-gray-500 select-none transition-colors ${
                      col.sortable ? 'cursor-pointer hover:text-gray-800' : 'cursor-grab'
                    } ${dragOverIdx === idx && dragIdx !== idx ? 'bg-indigo-50' : ''} ${
                      dragIdx === idx ? 'opacity-40' : ''
                    } ${col.className || ''}`}
                    tabIndex={col.sortable ? 0 : undefined}
                    onKeyDown={col.sortable ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSort(col.key);
                      }
                    } : undefined}
                    onClick={col.sortable ? () => onSort(col.key) : undefined}
                  >
                    <span className="inline-flex items-center gap-1">
                      <svg className="w-3 h-3 text-gray-300 shrink-0 mr-0.5" viewBox="0 0 12 12" fill="currentColor">
                        <circle cx="4" cy="3" r="1" /><circle cx="8" cy="3" r="1" />
                        <circle cx="4" cy="6" r="1" /><circle cx="8" cy="6" r="1" />
                        <circle cx="4" cy="9" r="1" /><circle cx="8" cy="9" r="1" />
                      </svg>
                      {col.label}
                      {col.sortable && <SortIcon active={sortKey === col.key} dir={sortKey === col.key ? sortDir : undefined} />}
                    </span>
                  </th>
                ))}
                {rowActions && <th className="px-6 py-3 font-medium text-gray-500 w-10" />}
                <th className="px-3 py-3 w-8">
                  <ColumnPicker
                    columns={columns}
                    visibleColumns={visibleColumns}
                    onChange={onColumnsChange}
                  />
                </th>
              </tr>

              {/* Column filter row */}
              {hasColumnFilters && (
                <tr className="border-b border-gray-100 bg-gray-50/50">
                  {selectable && <th className="pl-4 pr-2 py-1.5" />}
                  {visible.map((col) => (
                    <th key={col.key} className="px-6 py-1.5">
                      {col.filterable !== false ? (
                        <ColumnFilterInput
                          columnKey={col.key}
                          columnLabel={col.label}
                          value={columnFilters?.[col.key] || ''}
                          onChange={(v) => onColumnFilter!(col.key, v)}
                        />
                      ) : (
                        <span />
                      )}
                    </th>
                  ))}
                  {rowActions && <th className="px-6 py-1.5" />}
                  <th className="px-3 py-1.5" />
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-gray-50">
              {data.length === 0 ? (
                <tr>
                  <td colSpan={visible.length + (rowActions ? 1 : 0) + (selectable ? 1 : 0) + 1} className="py-12">
                    <EmptyState message={resolvedEmptyMessage} compact />
                  </td>
                </tr>
              ) : (
                data.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-gray-50 transition-colors ${onRowClick ? 'cursor-pointer' : ''} ${selectable && selectedSet.has(item.id) ? 'bg-indigo-50/50' : ''}`}
                    tabIndex={onRowClick ? 0 : undefined}
                    onKeyDown={onRowClick ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowClick(item);
                      }
                    } : undefined}
                    onClick={onRowClick ? () => onRowClick(item) : undefined}
                  >
                    {selectable && (
                      <td className="pl-4 pr-2 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          name={`datatable-select-${item.id}`}
                          aria-label={tTable('selectRow')}
                          checked={selectedSet.has(item.id)}
                          onChange={() => toggleRow(item.id)}
                          className="rounded-sm border-gray-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                    )}
                    {visible.map((col) => (
                      <td key={col.key} className={`px-6 py-3 ${col.className || ''}`}>
                        {col.render(item)}
                      </td>
                    ))}
                    {rowActions && (
                      <td className="px-6 py-3" onClick={(e) => e.stopPropagation()}>
                        {rowActions(item)}
                      </td>
                    )}
                    <td className="px-3 py-3" />
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {pagination && (pagination.pages > 1 || pagination.onPageSizeChange) && (
        <div className="px-6 py-3 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-gray-500">
              {pagination.pageSize
                ? tTable('showing', {
                    from: pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1,
                    to: Math.min(pagination.page * pagination.pageSize, pagination.total),
                    total: pagination.total,
                  })
                : tTable('total', { count: pagination.total })}
            </p>
            {pagination.onPageSizeChange && pagination.pageSizeOptions && pagination.pageSizeOptions.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-gray-500">
                <span>{tTable('rowsPerPage')}</span>
                <select
                  value={pagination.pageSize}
                  onChange={(e) => pagination.onPageSizeChange?.(Number(e.target.value))}
                  className="px-2 py-1 text-sm border border-gray-200 rounded-md bg-white text-gray-700 focus:ring-1 focus:ring-indigo-500 outline-hidden"
                >
                  {pagination.pageSizeOptions.map((size) => (
                    <option key={size} value={size}>{size}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {pagination.pages > 1 && (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => pagination.onPageChange(pagination.page - 1)}
                className="px-3 py-1 text-sm border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40"
              >
                {tTable('prev')}
              </button>
              <span className="px-2 py-1 text-sm text-gray-500">
                {pagination.page} / {pagination.pages}
              </span>
              <button
                type="button"
                disabled={pagination.page >= pagination.pages}
                onClick={() => pagination.onPageChange(pagination.page + 1)}
                className="px-3 py-1 text-sm border border-gray-200 rounded-md hover:bg-gray-50 disabled:opacity-40"
              >
                {tTable('next')}
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
