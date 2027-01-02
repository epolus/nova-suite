/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { escapeLdapFilter, ldapUserFilter, parseLdapUrl } from './ldap';

describe('LDAP helpers', () => {
  it('escapes filter metacharacters', () => {
    expect(escapeLdapFilter('a*b(c)\\d')).toBe('a\\2ab\\28c\\29\\5cd');
  });

  it('substitutes email and username into the user filter', () => {
    expect(ldapUserFilter('(mail={{email}})', 'ada@example.com')).toBe('(mail=ada@example.com)');
    expect(ldapUserFilter('(sAMAccountName={{username}})', 'ada@example.com')).toBe('(sAMAccountName=ada)');
  });

  it('accepts ldap and ldaps URLs', () => {
    expect(parseLdapUrl('ldaps://dc.example.com:636').hostname).toBe('dc.example.com');
    expect(() => parseLdapUrl('https://dc.example.com')).toThrow(/ldap/);
  });
});
