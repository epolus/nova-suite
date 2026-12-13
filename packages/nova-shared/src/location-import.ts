/* SPDX-License-Identifier: AGPL-3.0-only */

type QueryClient = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};

const UPDATE_FIELDS = ['name', 'code', 'country', 'state', 'city', 'zip', 'street', 'description', 'is_active'] as const;

export async function writeLocation(
  client: QueryClient,
  data: Record<string, unknown>,
  options: { mode: 'insert' | 'upsert'; upsertKey?: string | null; source: string },
): Promise<void> {
  const name = text(data.name);
  const code = text(data.code);
  if (!name) throw new Error('Name is required');
  if (!code) throw new Error('Code is required');

  const companyId = await resolveCompany(client, data.company);
  const parentId = await resolveParent(client, data.parent_location, code);
  const values = {
    name,
    code,
    country: text(data.country) || null,
    state: text(data.state) || null,
    city: text(data.city) || null,
    zip: text(data.zip) || null,
    street: text(data.street) || null,
    description: text(data.description) || null,
    is_active: data.is_active === undefined || data.is_active === null || data.is_active === ''
      ? true
      : data.is_active === true || data.is_active === 'true',
    companyId,
    parentId,
  };

  if (options.mode === 'upsert') {
    const matchCol = options.upsertKey || 'code';
    if (matchCol !== 'code' && matchCol !== 'name') {
      throw new Error(`Invalid upsert key column name "${matchCol}" for entity "locations"`);
    }
    const matchVal = matchCol === 'code' ? code : name;
    const existing = await client.query(
      `SELECT id FROM locations
       WHERE tenant_id = current_tenant_id() AND lower(${matchCol}) = lower($1)
       ORDER BY created_at
       LIMIT 2`,
      [matchVal],
    );
    if (existing.rows.length > 1) {
      throw new Error(`Multiple locations match ${matchCol} "${matchVal}"`);
    }
    if (existing.rows[0]?.id) {
      const sets: string[] = [];
      const params: unknown[] = [];
      for (const field of UPDATE_FIELDS) {
        if (field === matchCol) continue;
        if (data[field] === undefined) continue;
        params.push(values[field]);
        sets.push(`${field} = $${params.length}`);
      }
      if (data.company !== undefined) {
        params.push(companyId);
        sets.push(`company_id = $${params.length}`);
      }
      if (data.parent_location !== undefined) {
        params.push(parentId);
        sets.push(`parent_location_id = $${params.length}`);
      }
      if (sets.length > 0) {
        params.push(existing.rows[0].id);
        await client.query(
          `UPDATE locations SET ${sets.join(', ')}, updated_at = now()
           WHERE id = $${params.length} AND tenant_id = current_tenant_id()`,
          params,
        );
      }
      return;
    }
  }

  await client.query(
    `INSERT INTO locations (
       tenant_id, name, code, source, country, state, city, zip, street,
       parent_location_id, company_id, description, is_active
     ) VALUES (
       current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
     )`,
    [
      values.name,
      values.code,
      options.source,
      values.country,
      values.state,
      values.city,
      values.zip,
      values.street,
      values.parentId,
      values.companyId,
      values.description,
      values.is_active,
    ],
  );
}

function text(value: unknown): string {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

async function resolveCompany(client: QueryClient, value: unknown): Promise<string | null> {
  const ref = text(value);
  if (!ref) return null;
  const found = await client.query(
    `SELECT id FROM companies
     WHERE tenant_id = current_tenant_id()
       AND (lower(name) = lower($1) OR lower(code) = lower($1) OR id::text = lower($1))
     ORDER BY name
     LIMIT 1`,
    [ref],
  );
  return found.rows[0]?.id ? String(found.rows[0].id) : null;
}

async function resolveParent(client: QueryClient, value: unknown, selfCode: string): Promise<string | null> {
  const ref = text(value);
  if (!ref) return null;
  const found = await client.query(
    `SELECT id, code FROM locations
     WHERE tenant_id = current_tenant_id()
       AND (lower(code) = lower($1) OR lower(name) = lower($1))
     ORDER BY CASE WHEN lower(code) = lower($1) THEN 0 ELSE 1 END, name
     LIMIT 1`,
    [ref],
  );
  const row = found.rows[0];
  if (!row?.id) return null;
  if (String(row.code).toLowerCase() === selfCode.toLowerCase()) return null;
  return String(row.id);
}
