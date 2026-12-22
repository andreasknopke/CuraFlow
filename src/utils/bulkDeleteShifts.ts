import { planDb } from '@/api/client';
import type { PlanType } from '@/types';
import { enqueueBulkDelete } from './bulkDeleteQueue';

/**
 * Bulk delete of ShiftEntries.
 *
 * Why this exists: a "clear week/month" used to fire one DELETE request per
 * entry. With a full month that is hundreds of requests, which trips the API
 * rate limiter (HTTP 429 "Too many requests") and exhausts the tenant DB pool.
 *
 * Two layers fix that:
 *  1. The server accepts the whole batch in ONE request (`bulkDelete` action).
 *  2. A job queue serialises batches, so clearing several ranges back to back
 *     never overlaps.
 *
 * As a safety net a 429 is retried with backoff; if it persists, the batch is
 * halved and the halves are sent one after another (the "portion the batch"
 * fallback) instead of failing the whole clear.
 */

const MAX_RATE_LIMIT_RETRIES = 3;
const RETRY_BASE_DELAY_MS = 1000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function httpStatusOf(error: unknown): number | undefined {
    const status = (error as { status?: unknown } | null)?.status;
    return typeof status === 'number' ? status : undefined;
}

async function deleteBatch(ids: string[], planType: PlanType): Promise<void> {
    if (ids.length === 0) return;

    let attempt = 0;
    for (;;) {
        try {
            const client = planType === 'schedule' ? planDb.schedule.ShiftEntry : planDb.serviceStaffing.ShiftEntry;
            await client.bulkDelete(ids);
            return;
        } catch (error) {
            if (httpStatusOf(error) !== 429) throw error;

            attempt += 1;
            if (attempt > MAX_RATE_LIMIT_RETRIES) {
                // Still rate limited: split the batch and send the halves
                // sequentially. A single id cannot be split, so rethrow.
                if (ids.length < 2) throw error;
                const mid = Math.ceil(ids.length / 2);
                await deleteBatch(ids.slice(0, mid), planType);
                await deleteBatch(ids.slice(mid), planType);
                return;
            }
            await wait(RETRY_BASE_DELAY_MS * attempt);
        }
    }
}

/** Delete ShiftEntries by id: one request, queued, 429-resilient. */
export async function deleteShiftsBulk(ids: string[], planType: PlanType = 'schedule'): Promise<void> {
    await enqueueBulkDelete(() => deleteBatch(ids, planType));
}
