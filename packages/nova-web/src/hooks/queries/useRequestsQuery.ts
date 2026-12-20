/* SPDX-License-Identifier: AGPL-3.0-only */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { requests as requestsApi } from '@/api/client';
import { useLocaleContext } from '@/context/LocaleContext';
import { queryKeys } from './keys';

export function useRequestsList(
  apiParams: Record<string, string>,
  page: number,
  limit = 20,
  enabled = true,
) {
  const { locale } = useLocaleContext();
  return useQuery({
    queryKey: [...queryKeys.requests.list(apiParams, page, limit), locale],
    queryFn: () => requestsApi.list(apiParams, page, limit),
    enabled,
  });
}

export function useInvalidateRequests() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.requests.all });
}
