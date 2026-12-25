/* SPDX-License-Identifier: AGPL-3.0-only */

/** Run tenant work with a small concurrency cap so scans do not stampede the pool. */
export async function mapTenants<T>(
  tenants: Array<{ id: string }>,
  fn: (tenantId: string) => Promise<T>,
  concurrency = 3,
): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, tenants.length || 1)) }, async () => {
    while (next < tenants.length) {
      const index = next;
      next += 1;
      const tenant = tenants[index];
      if (!tenant) return;
      results[index] = await fn(tenant.id);
    }
  });
  await Promise.all(workers);
  return results;
}
