import { describe, it, expect, vi } from 'vitest';
import { enqueueBulkDelete } from '../bulkDeleteQueue';

describe('enqueueBulkDelete', () => {
    it('runs jobs one at a time (no overlap) and in FIFO order', async () => {
        const order: string[] = [];
        let inFlight = 0;
        let peak = 0;

        const makeJob = (name: string, ms: number) => async () => {
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            order.push(`${name}:start`);
            await new Promise((r) => setTimeout(r, ms));
            order.push(`${name}:end`);
            inFlight -= 1;
            return name;
        };

        // Fire three jobs "simultaneously" — they must not overlap.
        const p1 = enqueueBulkDelete(makeJob('A', 20));
        const p2 = enqueueBulkDelete(makeJob('B', 5));
        const p3 = enqueueBulkDelete(makeJob('C', 1));

        const results = await Promise.all([p1, p2, p3]);

        expect(results).toEqual(['A', 'B', 'C']);
        expect(peak).toBe(1);
        expect(order).toEqual(['A:start', 'A:end', 'B:start', 'B:end', 'C:start', 'C:end']);
    });

    it('resolves each job with its own value', async () => {
        const [a, b] = await Promise.all([
            enqueueBulkDelete(async () => 1),
            enqueueBulkDelete(async () => 2),
        ]);
        expect(a).toBe(1);
        expect(b).toBe(2);
    });

    it('does not break the queue when a job rejects', async () => {
        const boom = new Error('boom');
        const failing = vi.fn(async () => {
            throw boom;
        });
        const after = vi.fn(async () => 'ok');

        const pFail = enqueueBulkDelete(failing);
        const pAfter = enqueueBulkDelete(after);

        await expect(pFail).rejects.toThrow('boom');
        await expect(pAfter).resolves.toBe('ok');
        expect(after).toHaveBeenCalledTimes(1);
    });

    it('still runs later jobs after a rejection, preserving order', async () => {
        const seq: number[] = [];
        const p1 = enqueueBulkDelete(async () => {
            seq.push(1);
            throw new Error('x');
        });
        const p2 = enqueueBulkDelete(async () => {
            seq.push(2);
            return 'two';
        });
        await expect(p1).rejects.toBeInstanceOf(Error);
        await expect(p2).resolves.toBe('two');
        expect(seq).toEqual([1, 2]);
    });
});
