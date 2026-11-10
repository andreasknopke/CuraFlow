/**
 * Run an async mapper over items with a bounded number of in-flight tasks.
 *
 * Bulk ShiftEntry deletes used to fire one request per id either fully in
 * parallel (`Promise.all`, which exhausted the small DB connection pool and
 * surfaced as a silent DB error) or fully serially (correct but far too slow
 * for month tables with hundreds of entries). Bounded concurrency keeps the
 * load under the pool limit while still parallelising the network round-trips.
 *
 * Results are returned in input order. Rejections are collected per item so a
 * single failure does not abort the whole batch — callers decide how to report
 * partial failures.
 */
export interface SettledResult<T> {
  status: 'fulfilled' | 'rejected';
  value?: T;
  reason?: unknown;
}

/**
 * In-flight bulk ShiftEntry deletes. Kept below the tenant DB pool limit (5)
 * so a bulk clear never exhausts the connection pool.
 */
export const BULK_DELETE_CONCURRENCY = 4;

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<SettledResult<R>[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results: SettledResult<R>[] = new Array(items.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      try {
        results[index] = { status: 'fulfilled', value: await mapper(items[index], index) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
