/* SPDX-License-Identifier: AGPL-3.0-only */
import type { UserListItem } from '../api/client';

export function mergeUsers(primary: UserListItem[], extra: UserListItem[]): UserListItem[] {
  const seen = new Set(primary.map((user) => user.id));
  const merged = [...primary];
  for (const user of extra) {
    if (seen.has(user.id)) continue;
    seen.add(user.id);
    merged.unshift(user);
  }
  return merged;
}

export async function loadUsersWithSelected(
  fetchUsers: (params: { q?: string; ids?: string[]; limit?: number }) => Promise<{ users: UserListItem[] }>,
  opts: { q?: string; ids?: string[]; limit?: number },
): Promise<UserListItem[]> {
  const ids = (opts.ids ?? []).filter(Boolean);
  const [page, selected] = await Promise.all([
    fetchUsers({ q: opts.q, limit: opts.limit ?? 20 }),
    ids.length ? fetchUsers({ ids }) : Promise.resolve({ users: [] as UserListItem[] }),
  ]);
  return mergeUsers(page.users, selected.users);
}
