/* SPDX-License-Identifier: AGPL-3.0-only */
import { useStatusLabel } from '@/i18n/hooks';
import { toneClass, toneForValue } from './ui/tones';

export default function Badge({ value, className = '' }: { value: string; className?: string }) {
  const statusLabel = useStatusLabel();
  const label = statusLabel(value);
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize ${toneClass(toneForValue(value))} ${className}`}
    >
      {label}
    </span>
  );
}
