/* SPDX-License-Identifier: AGPL-3.0-only */
import { useCallback, useEffect, useState } from 'react';
import { auth, incidents, type UserListItem } from '../api/client';

export function useUserTypeahead(kind: 'users' | 'callers', selectedId?: string) {
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [fetched, setFetched] = useState<UserListItem | null>(null);

  const search = useCallback((q: string) => {
    const request = kind === 'callers' ? incidents.callers({ q, limit: 20 }) : auth.users({ q, limit: 20 });
    request.then((res) => setUsers(res.users)).catch(() => setUsers([]));
  }, [kind]);

  useEffect(() => {
    search('');
  }, [search]);

  const selectedFromList = selectedId ? users.find((user) => user.id === selectedId) : undefined;

  useEffect(() => {
    if (!selectedId || selectedFromList) return;
    let cancelled = false;
    const request = kind === 'callers'
      ? incidents.callers({ ids: [selectedId] })
      : auth.users({ ids: [selectedId] });
    request
      .then((res) => { if (!cancelled) setFetched(res.users[0] ?? null); })
      .catch(() => { if (!cancelled) setFetched(null); });
    return () => { cancelled = true; };
  }, [kind, selectedId, selectedFromList]);

  const selected = !selectedId
    ? null
    : selectedFromList ?? (fetched?.id === selectedId ? fetched : null);

  return { users, selected, search };
}
