/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { roleCanRunMigrations } from './db-checks';

describe('roleCanRunMigrations', () => {
  it('accepts a Compose superuser, BYPASSRLS role, managed admin, or nova_definer member', () => {
    expect(roleCanRunMigrations({
      rolsuper: true, rolbypassrls: false, rolcreaterole: false, is_definer_member: false,
    })).toBe(true);
    expect(roleCanRunMigrations({
      rolsuper: false, rolbypassrls: true, rolcreaterole: false, is_definer_member: false,
    })).toBe(true);
    expect(roleCanRunMigrations({
      rolsuper: false, rolbypassrls: false, rolcreaterole: true, is_definer_member: false,
    })).toBe(true);
    expect(roleCanRunMigrations({
      rolsuper: false, rolbypassrls: false, rolcreaterole: false, is_definer_member: true,
    })).toBe(true);
  });

  it('rejects nova_runtime', () => {
    expect(roleCanRunMigrations({
      rolsuper: false, rolbypassrls: false, rolcreaterole: false, is_definer_member: false,
    })).toBe(false);
  });
});
