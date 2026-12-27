/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import type { ChangeType } from '@/api/client';
import {
  defaultActiveChangeTypeId,
  isSelectableChangeType,
  selectableChangeTypes,
} from './changeTypeOptions';

function type(partial: Partial<ChangeType> & Pick<ChangeType, 'id' | 'name' | 'is_active'>): ChangeType {
  return {
    description: null,
    requires_cab_approval: true,
    requires_manager_approval: true,
    auto_approve: false,
    default_risk_level: 'medium',
    max_implementation_hours: null,
    approval_config: {},
    created_at: '',
    updated_at: '',
    ...partial,
  };
}

const types = [
  type({ id: 'emergency', name: 'emergency', is_active: false }),
  type({ id: 'normal', name: 'normal', is_active: true }),
  type({ id: 'normal1', name: 'normal1', is_active: false }),
  type({ id: 'standard', name: 'standard', is_active: true }),
];

describe('change type options', () => {
  it('hides inactive types from a new change', () => {
    expect(selectableChangeTypes(types).map((item) => item.id)).toEqual(['normal', 'standard']);
  });

  it('keeps the current inactive type on an existing change', () => {
    expect(selectableChangeTypes(types, 'normal1').map((item) => item.id)).toEqual([
      'normal',
      'normal1',
      'standard',
    ]);
  });

  it('defaults a new change to the first active type', () => {
    expect(defaultActiveChangeTypeId(types)).toBe('normal');
  });

  it('allows keeping the current inactive type and rejects switching to another inactive type', () => {
    expect(isSelectableChangeType(types, 'normal1', 'normal1')).toBe(true);
    expect(isSelectableChangeType(types, 'emergency', 'normal1')).toBe(false);
    expect(isSelectableChangeType(types, 'normal', 'normal1')).toBe(true);
  });
});
