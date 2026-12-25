/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { keysetNeighborClauses } from './keyset-nav';

describe('keysetNeighborClauses', () => {
  it('walks DESC NULLS LAST with id as the tie-breaker', () => {
    const clauses = keysetNeighborClauses('i.created_at', 'i.id', 'DESC', '$4', '$5');
    expect(clauses.nextWhere).toContain('i.created_at < $4');
    expect(clauses.nextWhere).toContain('i.id < $5');
    expect(clauses.prevWhere).toContain('i.created_at > $4');
    expect(clauses.prevOrder).toContain('ASC NULLS FIRST');
    expect(clauses.nextOrder).toContain('DESC NULLS LAST');
  });

  it('walks ASC NULLS LAST with id as the tie-breaker', () => {
    const clauses = keysetNeighborClauses('ci.name', 'ci.id', 'ASC', '$2', '$3');
    expect(clauses.nextWhere).toContain('ci.name > $2');
    expect(clauses.nextWhere).toContain('ci.id > $3');
    expect(clauses.prevWhere).toContain('ci.name < $2');
  });
});
