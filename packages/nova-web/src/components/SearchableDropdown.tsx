/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useRef, useEffect, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { useFieldControl } from './ui/fieldControl';

interface Props<T> {
  items: T[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClear: () => void;
  getItemId: (item: T) => string;
  getDisplayText: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  filterFn?: (item: T, search: string) => boolean;
  onSearch?: (query: string) => void;
  fallbackDisplayText?: string;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  ariaLabel?: string;
}

export function SearchableDropdown<T>({
  items,
  selectedId,
  onSelect,
  onClear,
  getItemId,
  getDisplayText,
  renderItem,
  filterFn,
  onSearch,
  fallbackDisplayText,
  placeholder,
  className,
  id,
  name,
  ariaLabel,
}: Props<T>) {
  const t = useTranslations('components.searchableDropdown');
  const tFilters = useTranslations('common.filters');
  const resolvedPlaceholder = placeholder ?? tFilters('searchPlaceholder');
  const field = useFieldControl(name, id);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const selectedItem = items.find((i) => getItemId(i) === selectedId) ?? null;

  const matchesSearch = (item: T) =>
    filterFn
      ? filterFn(item, search)
      : getDisplayText(item).toLowerCase().includes(search.toLowerCase());
  const filtered = search
    ? items.filter(matchesSearch).slice(0, 20)
    : items.slice(0, 20);

  useEffect(() => {
    if (!onSearch || !open) return;
    const handle = window.setTimeout(() => onSearch(search), 200);
    return () => window.clearTimeout(handle);
  }, [onSearch, open, search]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setSearch('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const displayValue = open
    ? search
    : selectedItem
      ? getDisplayText(selectedItem)
      : (fallbackDisplayText ?? '');

  const inputCls =
    'w-full px-3 py-2 border border-border rounded-lg bg-card text-sm text-foreground focus:ring-2 focus:ring-ring focus:border-ring outline-hidden';

  return (
    <div ref={ref} className={`relative ${className ?? ''}`}>
      <input
        id={field.id}
        name={field.name}
        type="text"
        value={displayValue}
        onChange={(e) => { setSearch(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder={resolvedPlaceholder}
        aria-label={ariaLabel ?? resolvedPlaceholder}
        className={inputCls}
      />
      {selectedId && !open && (
        <button
          type="button"
          onClick={() => { onClear(); setSearch(''); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-sm"
        >
          &#10005;
        </button>
      )}
      {open && (
        <div className="absolute z-20 w-full mt-1 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg max-h-48 overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">{t('noResults')}</p>
          ) : (
            filtered.map((item) => {
              const itemId = getItemId(item);
              return (
                <button
                  key={itemId}
                  type="button"
                  onClick={() => { onSelect(itemId); setSearch(''); setOpen(false); }}
                  className={`w-full text-left px-3 py-2 text-sm hover:bg-accent ${itemId === selectedId ? 'bg-accent font-medium' : ''}`}
                >
                  {renderItem(item)}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
