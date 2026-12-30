/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { optionalUuid, parseUuidList } from './cmdb-service-map';

describe('parseUuidList', () => {
  it('parses unique CI ids', () => {
    expect(parseUuidList('f0000000-0000-0000-0000-000000000003,f0000000-0000-0000-0000-000000000004')).toEqual([
      'f0000000-0000-0000-0000-000000000003',
      'f0000000-0000-0000-0000-000000000004',
    ]);
  });

  it('rejects invalid identifiers', () => {
    expect(() => parseUuidList('not-a-uuid')).toThrow(/Invalid identifier/);
  });
});

describe('optionalUuid', () => {
  it('treats empty values as null', () => {
    expect(optionalUuid('')).toBeNull();
    expect(optionalUuid(null)).toBeNull();
  });
});
