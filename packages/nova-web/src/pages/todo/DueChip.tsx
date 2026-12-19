/* SPDX-License-Identifier: AGPL-3.0-only */
import { formatDate } from '@/utils/dateTime';

export function DueChip({ value, empty }: { value: string | null | undefined; empty: string }) {
  if (!value) return <span className="text-gray-400">{empty}</span>;
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
      {formatDate(value)}
    </span>
  );
}
