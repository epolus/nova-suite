/* SPDX-License-Identifier: AGPL-3.0-only */

export type KeysetSortDir = 'ASC' | 'DESC';

/**
 * Predicates for the row immediately before/after the current record in
 * `ORDER BY sortExpr dir NULLS LAST, id dir`.
 * `sortParam` / `idParam` are SQL placeholders for the current row's values.
 * Sort placeholders are only compared to `sortExpr` so Postgres can infer
 * timestamptz/integer/enum types. `$n IS NULL` and `$n::text` both break that.
 */
export function keysetNeighborClauses(
  sortExpr: string,
  idExpr: string,
  dir: KeysetSortDir,
  sortParam: string,
  idParam: string,
  sortValueIsNull = false,
): { prevWhere: string; nextWhere: string; prevOrder: string; nextOrder: string } {
  const idCmpNext = dir === 'DESC' ? '<' : '>';
  const idCmpPrev = dir === 'DESC' ? '>' : '<';
  const sortCmpNext = dir === 'DESC' ? '<' : '>';
  const sortCmpPrev = dir === 'DESC' ? '>' : '<';
  const reverseDir: KeysetSortDir = dir === 'DESC' ? 'ASC' : 'DESC';

  const nextWhere = sortValueIsNull
    ? `(${sortExpr} IS NULL AND ${idExpr} ${idCmpNext} ${idParam})`
    : `(
    ${sortExpr} ${sortCmpNext} ${sortParam}
    OR ${sortExpr} IS NULL
    OR (${sortExpr} = ${sortParam} AND ${idExpr} ${idCmpNext} ${idParam})
  )`;

  const prevWhere = sortValueIsNull
    ? `(
    ${sortExpr} IS NOT NULL
    OR (${sortExpr} IS NULL AND ${idExpr} ${idCmpPrev} ${idParam})
  )`
    : `(
    ${sortExpr} ${sortCmpPrev} ${sortParam}
    OR (${sortExpr} = ${sortParam} AND ${idExpr} ${idCmpPrev} ${idParam})
  )`;

  return {
    prevWhere,
    nextWhere,
    prevOrder: `ORDER BY ${sortExpr} ${reverseDir} NULLS FIRST, ${idExpr} ${reverseDir}`,
    nextOrder: `ORDER BY ${sortExpr} ${dir} NULLS LAST, ${idExpr} ${dir}`,
  };
}

/**
 * Read the current row's sort value in SQL. Binding a JS Date drops
 * timestamptz microseconds, which makes the current row match as its own neighbor.
 */
export function currentSortValueSql(
  sortExpr: string,
  fromSql: string,
  idExpr: string,
  idParam: string,
): string {
  return `(SELECT ${sortExpr} ${fromSql} WHERE ${idExpr} = ${idParam})`;
}
