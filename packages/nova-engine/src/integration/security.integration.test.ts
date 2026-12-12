/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEED_ADMIN, TENANT_A, TENANT_B, USER_A, adminClient, runtimeClient, setTenantContext } from './pg';

describe('security regressions (integration)', () => {
  const admin = adminClient();
  const runtime = runtimeClient();
  const incidentId = 'c1000000-0000-0000-0000-00000000f090';

  beforeAll(async () => {
    await admin.connect();
    await runtime.connect();
    await admin.query('DELETE FROM incidents WHERE id = $1', [incidentId]);
  });

  afterAll(async () => {
    await admin.query('DELETE FROM incidents WHERE id = $1', [incidentId]);
    await admin.end();
    await runtime.end();
  });

  it('stores SQL metacharacters as literal incident titles', async () => {
    const payload = "'; DROP TABLE incidents; --";
    await admin.query(
      `INSERT INTO incidents (id, tenant_id, number, title, status, impact, urgency, priority, caller_id)
       VALUES ($1, $2, 'INC-SEC-0001', $3, 'new', 'low', 'low', 5, $4)`,
      [incidentId, TENANT_A, payload, SEED_ADMIN],
    );
    const stored = await admin.query<{ title: string }>('SELECT title FROM incidents WHERE id = $1', [incidentId]);
    expect(stored.rows[0]?.title).toBe(payload);
    const stillThere = await admin.query(`SELECT to_regclass('public.incidents') AS name`);
    expect(stillThere.rows[0]?.name).toBe('incidents');
  });

  it('hides another tenant incident from the runtime role', async () => {
    await setTenantContext(runtime, TENANT_B, USER_A, 'admin');
    const hidden = await runtime.query('SELECT id FROM incidents WHERE id = $1', [incidentId]);
    expect(hidden.rowCount).toBe(0);
  });

  it('refuses tenant writes from the runtime role', async () => {
    await setTenantContext(runtime, TENANT_A, USER_A, 'platform_admin');
    await expect(
      runtime.query(`UPDATE tenants SET name = name WHERE id = $1`, [TENANT_A]),
    ).rejects.toThrow(/permission denied/i);
  });

  it('keeps workflow start jobs isolated by tenant', async () => {
    await setTenantContext(runtime, TENANT_B, USER_A, 'admin');
    const rows = await runtime.query(
      `SELECT id FROM workflow_start_jobs WHERE tenant_id = $1`,
      [TENANT_A],
    );
    expect(rows.rowCount).toBe(0);
  });
});
