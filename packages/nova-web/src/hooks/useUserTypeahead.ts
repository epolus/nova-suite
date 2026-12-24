/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useState } from 'react';
import { auth, incidents, type UserListItem } from '../api/client';

export function useUserTypeahead(kind: 'users' | 'callers', selectedId?: string) {
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [selected, setSelected] = useState<UserListItem | null>(null);

  const search = useCallback((q: string) => {
    const request = kind === 'callers' ? incidents.callers({ q, limit: 20 }) : auth.users({ q, limit: 20 });
    request.then((res) => setUsers(res.users)).catch(() => setUsers([]));
  }, [kind]);

  useEffect(() => {
    search('');
  }, [search]);

  useEffect(() => {
    if (!selectedId) {
      setSelected(null);
      return;
    }
    const existing = users.find((user) => user.id === selectedId);
    if (existing) {
      setSelected(existing);
      return;
    }
    const request = kind === 'callers'
      ? incidents.callers({ ids: [selectedId] })
      : auth.users({ ids: [selectedId] });
    request.then((res) => setSelected(res.users[0] ?? null)).catch(() => setSelected(null));
  }, [kind, selectedId, users]);

  return { users, selected, search };
}
