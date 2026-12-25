/* SPDX-License-Identifier: AGPL-3.0-only */
import { describe, expect, it } from 'vitest';
import { currentSortValueSql, keysetNeighborClauses } from './keyset-nav';

describe('keysetNeighborClauses', () => {
  it('walks DESC NULLS LAST with id as the tie-breaker', () => {
    const clauses = keysetNeighborClauses('i.created_at', 'i.id', 'DESC', '$4', '$5');
    expect(clauses.nextWhere).toContain('i.created_at < $4');
    expect(clauses.nextWhere).toContain('i.id < $5');
    expect(clauses.nextWhere).not.toContain('$4 IS N');
    expect(clauses.nextWhere).not.toContain('$4::text');
    expect(clauses.prevWhere).toContain('i.created_at > $4');
    expect(clauses.prevWhere).not.toContain('$4::text');
    expect(clauses.prevOrder).toContain('ASC NULLS FIRST');
    expect(clauses.nextOrder).toContain('DESC NULLS LAST');
  });

  it('walks ASC NULLS LAST with id as the tie-breaker', () => {
    const clauses = keysetNeighborClauses('ci.name', 'ci.id', 'ASC', '$2', '$3');
    expect(clauses.nextWhere).toContain('ci.name > $2');
    expect(clauses.nextWhere).toContain('ci.id > $3');
    expect(clauses.prevWhere).toContain('ci.name < $2');
  });

  it('uses id-only predicates when the current sort value is null', () => {
    const clauses = keysetNeighborClauses('i.sla_due_at', 'i.id', 'DESC', '$4', '$5', true);
    expect(clauses.nextWhere).toBe('(i.sla_due_at IS NULL AND i.id < $5)');
    expect(clauses.prevWhere).toContain('i.sla_due_at IS NOT NULL');
    expect(clauses.nextWhere).not.toContain('$4');
    expect(clauses.prevWhere).not.toContain('$4');
  });

  it('reads the current sort value from SQL instead of a bound JS value', () => {
    expect(currentSortValueSql('i.updated_at', 'FROM incidents i', 'i.id', '$3'))
      .toBe('(SELECT i.updated_at FROM incidents i WHERE i.id = $3)');
  });
});
