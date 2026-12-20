/* SPDX-License-Identifier: AGPL-3.0-only */

const PRIMARY_ROLES = ['admin', 'platform_admin'] as const;

export function summarizeHeaderRoles(roles: string[] | undefined): {
  primary: string;
  extra: number;
  title: string;
} {
  const list = (roles || []).map((role) => role.trim()).filter(Boolean);
  const title = list.join(', ');
  if (list.length === 0) return { primary: '', extra: 0, title: '' };
  const primary = PRIMARY_ROLES.find((role) => list.includes(role)) || list[0] || '';
  return { primary, extra: Math.max(list.length - 1, 0), title };
}
