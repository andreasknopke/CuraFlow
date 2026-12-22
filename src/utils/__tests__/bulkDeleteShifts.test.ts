import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const bulkDelete = vi.fn();

vi.mock('@/api/client', () => ({
    planDb: {
        schedule: { ShiftEntry: { bulkDelete: (...args: unknown[]) => bulkDelete(...args) } },
        serviceStaffing: { ShiftEntry: { bulkDelete: (...args: unknown[]) => bulkDelete(...args) } },
    },
}));

import { deleteShiftsBulk } from '../bulkDeleteShifts';

function httpError(status: number): Error {
    const error = new Error(`HTTP ${status}`) as Error & { status: number };
    error.status = status;
    return error;
}

/** Run a queued bulk delete and fast-forward through any backoff waits. */
async function runWithTimers(promise: Promise<void>): Promise<{ ok: true } | { ok: false; error: unknown }> {
    // Attach the handlers immediately so a fast rejection is never "unhandled".
    const settled = promise.then(
        () => ({ ok: true as const }),
        (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    return settled;
}

describe('deleteShiftsBulk', () => {
    beforeEach(() => {
        bulkDelete.mockReset();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('sends the whole batch in a single request', async () => {
        bulkDelete.mockResolvedValue([]);
        await runWithTimers(deleteShiftsBulk(['a', 'b', 'c']));
        expect(bulkDelete).toHaveBeenCalledTimes(1);
        expect(bulkDelete).toHaveBeenCalledWith(['a', 'b', 'c']);
    });

    it('does nothing for an empty id list', async () => {
        await runWithTimers(deleteShiftsBulk([]));
        expect(bulkDelete).not.toHaveBeenCalled();
    });

    it('retries a 429 and succeeds without splitting', async () => {
        bulkDelete.mockRejectedValueOnce(httpError(429)).mockResolvedValueOnce([]);

        await runWithTimers(deleteShiftsBulk(['a', 'b']));

        expect(bulkDelete).toHaveBeenCalledTimes(2);
        expect(bulkDelete).toHaveBeenLastCalledWith(['a', 'b']);
    });

    it('splits the batch into halves when the 429 persists', async () => {
        for (let i = 0; i < 4; i += 1) bulkDelete.mockRejectedValueOnce(httpError(429));
        bulkDelete.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

        await runWithTimers(deleteShiftsBulk(['a', 'b', 'c', 'd']));

        const calls = bulkDelete.mock.calls.map((c) => c[0]);
        expect(calls).toEqual([
            ['a', 'b', 'c', 'd'],
            ['a', 'b', 'c', 'd'],
            ['a', 'b', 'c', 'd'],
            ['a', 'b', 'c', 'd'],
            ['a', 'b'],
            ['c', 'd'],
        ]);
    });

    it('rethrows non-429 errors without retrying or splitting', async () => {
        bulkDelete.mockRejectedValue(httpError(500));

        const result = await runWithTimers(deleteShiftsBulk(['a']));
        expect(result.ok).toBe(false);
        expect((result as { error: Error }).error.message).toBe('HTTP 500');
        expect(bulkDelete).toHaveBeenCalledTimes(1);
    });

    it('rethrows a 429 for a single id (cannot be split further)', async () => {
        bulkDelete.mockRejectedValue(httpError(429));

        const result = await runWithTimers(deleteShiftsBulk(['a']));
        expect(result.ok).toBe(false);
        expect((result as { error: Error }).error.message).toBe('HTTP 429');
        // initial attempt + 3 retries, then the split is impossible → rethrow.
        expect(bulkDelete).toHaveBeenCalledTimes(4);
    });

    it('serialises concurrent batches instead of overlapping them', async () => {
        let inFlight = 0;
        let peak = 0;
        bulkDelete.mockImplementation(async () => {
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            await new Promise((r) => setTimeout(r, 5));
            inFlight -= 1;
            return [];
        });

        const both = Promise.all([deleteShiftsBulk(['a']), deleteShiftsBulk(['b'])]);
        await vi.advanceTimersByTimeAsync(60_000);
        await both;

        expect(peak).toBe(1);
        expect(bulkDelete).toHaveBeenCalledTimes(2);
    });
});
