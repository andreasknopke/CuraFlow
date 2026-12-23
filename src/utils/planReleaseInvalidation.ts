import type { QueryClient } from '@tanstack/react-query';

/** Refresh audit badges together with the plan data after a successful write. */
export function invalidatePlanReleaseQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: ['plan-release'] });
}
