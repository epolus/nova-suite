/* SPDX-License-Identifier: AGPL-3.0-only */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiHeaders, login, startTestApp, type TestApp } from './http-app';

const ADMIN_EMAIL = 'admin@acme.local';
const ADMIN_PASSWORD = 'admin123';
const DB_CI = 'f0000000-0000-0000-0000-000000000003';
const API_CI = 'f0000000-0000-0000-0000-000000000004';
const WEB_CI = 'f0000000-0000-0000-0000-000000000001';

describe('CMDB service mapping (integration)', () => {
  let app: TestApp;
  let token: string;

  beforeAll(async () => {
    app = await startTestApp();
    ({ token } = await login(app.baseUrl, ADMIN_EMAIL, ADMIN_PASSWORD));
  }, 60_000);

  afterAll(async () => {
    await app.close();
  });

  it('treats database failure as impacting Nova API', async () => {
    const res = await fetch(`${app.baseUrl}/api/cmdb/items/${DB_CI}/impact?depth=3`, {
      headers: apiHeaders(token),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { impacted_items: Array<{ ci_id: string; ci_name: string }> };
    const ids = body.impacted_items.map((item) => item.ci_id);
    expect(ids).toContain(API_CI);
  });

  it('returns linked operational services and open work for a CI', async () => {
    const serviceRes = await fetch(`${app.baseUrl}/api/admin/services`, { headers: apiHeaders(token) });
    expect(serviceRes.status).toBe(200);
    const services = await serviceRes.json() as { services: Array<{ name: string; cmdb_ci_id: string | null }> };
    const email = services.services.find((row) => row.name === 'Email Service');
    expect(email?.cmdb_ci_id).toBeTruthy();

    const overlay = await fetch(
      `${app.baseUrl}/api/cmdb/work-overlay?ci_ids=${WEB_CI}`,
      { headers: apiHeaders(token) },
    );
    expect(overlay.status).toBe(200);
    const work = await overlay.json() as { items: Array<{ ci_id: string; open_incidents: number }> };
    expect(work.items[0]?.ci_id).toBe(WEB_CI);
    expect(work.items[0]?.open_incidents).toBeGreaterThan(0);

    const mailGateway = 'f6000000-0000-0000-0000-000000000007';
    const affected = await fetch(
      `${app.baseUrl}/api/incidents/by-ci/${mailGateway}`,
      { headers: apiHeaders(token) },
    );
    expect(affected.status).toBe(200);
    const affectedBody = await affected.json() as { incidents: Array<{ number: string }> };
    expect(affectedBody.incidents.some((row) => row.number === 'INC0000901')).toBe(true);
  });
});
