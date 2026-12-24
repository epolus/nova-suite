/* SPDX-License-Identifier: AGPL-3.0-only */

export type KeysetSortDir = 'ASC' | 'DESC';

/**
 * Predicates for the row immediately before/after the current record in
 * `ORDER BY sortExpr dir NULLS LAST, id dir`.
 * `sortParam` / `idParam` are SQL placeholders for the current row's values.
 */
export function keysetNeighborClauses(
  sortExpr: string,
  idExpr: string,
  dir: KeysetSortDir,
  sortParam: string,
  idParam: string,
): { prevWhere: string; nextWhere: string; prevOrder: string; nextOrder: string } {
  const idCmpNext = dir === 'DESC' ? '<' : '>';
  const idCmpPrev = dir === 'DESC' ? '>' : '<';
  const sortCmpNext = dir === 'DESC' ? '<' : '>';
  const sortCmpPrev = dir === 'DESC' ? '>' : '<';
  const reverseDir: KeysetSortDir = dir === 'DESC' ? 'ASC' : 'DESC';

  const nextWhere = `(
    (${sortParam}::text IS NOT NULL AND (
      ${sortExpr} ${sortCmpNext} ${sortParam}
      OR ${sortExpr} IS NULL
      OR (${sortExpr} = ${sortParam} AND ${idExpr} ${idCmpNext} ${idParam})
    ))
    OR (${sortParam}::text IS NULL AND ${sortExpr} IS NULL AND ${idExpr} ${idCmpNext} ${idParam})
  )`;

  const prevWhere = `(
    (${sortParam}::text IS NOT NULL AND (
      ${sortExpr} ${sortCmpPrev} ${sortParam}
      OR (${sortExpr} = ${sortParam} AND ${idExpr} ${idCmpPrev} ${idParam})
    ))
    OR (${sortParam}::text IS NULL AND (
      ${sortExpr} IS NOT NULL
      OR (${sortExpr} IS NULL AND ${idExpr} ${idCmpPrev} ${idParam})
    ))
  )`;

  return {
    prevWhere,
    nextWhere,
    prevOrder: `ORDER BY ${sortExpr} ${reverseDir} NULLS FIRST, ${idExpr} ${reverseDir}`,
    nextOrder: `ORDER BY ${sortExpr} ${dir} NULLS LAST, ${idExpr} ${dir}`,
  };
}
