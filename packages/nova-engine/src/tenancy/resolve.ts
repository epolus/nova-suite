/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Request } from 'express';
import { config } from '../config';
import { db } from '../data/db';

export type ResolvedTenant = {
  id: string;
  status: string;
  slug: string;
};

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function tenantSlugFromHost(hostHeader: string): string | null {
  const hostname = hostHeader.split(',')[0]?.trim().split(':')[0]?.toLowerCase() ?? '';
  if (!hostname || hostname === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) return null;
  const parts = hostname.split('.').filter(Boolean);
  // tenant.example.com-style hosts use the leftmost label only when a tenant
  // subdomain sits in front of the application host (tenant.app.example.com).
  if (parts.length < 4) return null;
  const slug = parts[0];
  if (!slug || slug === 'www' || !SLUG_PATTERN.test(slug)) return null;
  return slug;
}

export function requestHost(req: Request): string {
  const forwarded = req.headers['x-forwarded-host'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded;
  return req.headers.host ?? '';
}

/** Resolve the tenant for pre-auth requests from slug, host, then the primary tenant. */
export async function resolveLoginTenant(req: Request): Promise<ResolvedTenant> {
  const headerSlug = String(req.headers['x-tenant-slug'] ?? '').trim().toLowerCase();
  const host = requestHost(req);
  const slug = headerSlug || tenantSlugFromHost(host);

  if (slug && SLUG_PATTERN.test(slug)) {
    const bySlug = await db.getOne<ResolvedTenant>(
      'SELECT id, status, slug FROM lookup_tenant_by_slug($1)',
      [slug],
    );
    if (bySlug) return bySlug;
  }

  const hostname = host.split(',')[0]?.trim().split(':')[0]?.toLowerCase() ?? '';
  if (hostname) {
    const byHost = await db.getOne<ResolvedTenant>(
      'SELECT id, status, slug FROM lookup_tenant_by_host($1)',
      [hostname],
    );
    if (byHost) return byHost;
  }

  const status = await db.getOne<{ lookup_tenant_status: string }>(
    'SELECT lookup_tenant_status($1::uuid) AS lookup_tenant_status',
    [config.tenancy.primaryTenantId],
  );
  return {
    id: config.tenancy.primaryTenantId,
    status: status?.lookup_tenant_status ?? 'active',
    slug: 'primary',
  };
}

export function rateLimitTenantKey(req: Request): string {
  const headerSlug = String(req.headers['x-tenant-slug'] ?? '').trim().toLowerCase();
  return headerSlug || tenantSlugFromHost(requestHost(req)) || config.tenancy.primaryTenantId;
}
