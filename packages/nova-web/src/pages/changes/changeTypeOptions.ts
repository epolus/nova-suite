/* SPDX-License-Identifier: AGPL-3.0-only */
import type { ChangeType } from '@/api/client';

export function selectableChangeTypes(
  types: ChangeType[],
  currentTypeId?: string,
): ChangeType[] {
  return types.filter((type) => type.is_active || type.id === currentTypeId);
}

export function defaultActiveChangeTypeId(types: ChangeType[]): string {
  return types.find((type) => type.is_active)?.id || '';
}

export function isSelectableChangeType(
  types: ChangeType[],
  typeId: string,
  currentTypeId?: string,
): boolean {
  const selected = types.find((type) => type.id === typeId);
  if (!selected) return false;
  return selected.is_active || selected.id === currentTypeId;
}
