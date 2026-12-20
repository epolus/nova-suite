/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import { catalog } from '../api/client';

type CostCenterOption = { id: string; code: string; name: string; is_active: boolean };

function costCenterLabel(center: CostCenterOption): string {
  return `${center.code} — ${center.name}`;
}

export function CostCenterRefPicker({ id, name, ariaLabel, value, onChange, placeholder }: {
  id: string;
  name: string;
  ariaLabel: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const t = useTranslations('components.dynamicFormField');
  const [inputText, setInputText] = useState('');
  const [centers, setCenters] = useState<CostCenterOption[]>([]);
  const [open, setOpen] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState('');
  const [loaded, setLoaded] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    catalog.costCenters().then((res) => {
      const all = res.cost_centers.map((center) => ({
        id: center.id,
        code: center.code,
        name: center.name,
        is_active: center.is_active,
      }));
      setCenters(all);
      setLoaded(true);
      if (value) {
        const found = all.find((center) => center.id === value);
        if (found) {
          const label = costCenterLabel(found);
          setSelectedLabel(label);
          setInputText(label);
        }
      }
    }).catch(() => setLoaded(true));
    // Load once on mount; the initial value is resolved here too.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        if (value && selectedLabel) setInputText(selectedLabel);
        else if (!value) setInputText('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [value, selectedLabel]);

  const active = centers.filter((center) => center.is_active);
  const query = inputText.toLowerCase();
  const filtered = inputText && open
    ? active.filter((center) => center.code.toLowerCase().includes(query)
      || center.name.toLowerCase().includes(query))
    : active;

  const handleFocus = () => {
    setOpen(true);
    if (value && selectedLabel) setInputText('');
  };

  const handleSelect = (center: CostCenterOption) => {
    const label = costCenterLabel(center);
    onChange(center.id);
    setSelectedLabel(label);
    setInputText(label);
    setOpen(false);
  };

  const handleClear = () => {
    onChange('');
    setSelectedLabel('');
    setInputText('');
  };

  return (
    <div className="relative" ref={containerRef}>
      <div className="relative">
        <input
          id={id}
          name={name}
          aria-label={ariaLabel}
          value={inputText}
          onChange={(e) => { setInputText(e.target.value); if (!open) setOpen(true); }}
          onFocus={handleFocus}
          placeholder={placeholder || t('searchCostCenter')}
          className="w-full px-3 py-2 pr-8 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-ring focus:border-ring outline-hidden"
        />
        {value && !open && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-lg leading-none"
          >&times;</button>
        )}
      </div>
      {open && (
        <div className="absolute z-20 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
          {!loaded ? (
            <div className="px-3 py-3 text-xs text-gray-400 text-center">{t('loadingCostCenters')}</div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-3 text-xs text-gray-400 text-center">
              {inputText ? t('noCostCenterMatching', { query: inputText }) : t('noCostCenterFound')}
            </div>
          ) : (
            filtered.slice(0, 25).map((center) => (
              <button
                key={center.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleSelect(center)}
                className={`w-full text-left px-3 py-2.5 text-sm hover:bg-primary/10 flex items-center justify-between border-b border-gray-50 last:border-0 transition-colors ${
                  center.id === value ? 'bg-primary/10' : ''
                }`}
              >
                <span className="font-medium text-gray-900 truncate">{center.name}</span>
                <span className="text-xs text-gray-400 shrink-0 ml-2">{center.code}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
