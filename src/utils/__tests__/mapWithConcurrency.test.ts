import { describe, it, expect, vi } from 'vitest';
import { mapWithConcurrency } from '../mapWithConcurrency';

describe('mapWithConcurrency', () => {
    it('returns results in input order', async () => {
        const items = [1, 2, 3, 4, 5];
        // Later items resolve faster than earlier ones.
        const results = await mapWithConcurrency(items, 2, (n) =>
            new Promise<number>((resolve) => setTimeout(() => resolve(n * 10), (6 - n) * 5)),
        );
        expect(results.map((r) => r.value)).toEqual([10, 20, 30, 40, 50]);
    });

    it('never exceeds the concurrency limit', async () => {
        let inFlight = 0;
        let peak = 0;
        const items = Array.from({ length: 12 }, (_, i) => i);
        await mapWithConcurrency(items, 3, async () => {
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            await new Promise((r) => setTimeout(r, 5));
            inFlight -= 1;
        });
        expect(peak).toBeLessThanOrEqual(3);
        expect(peak).toBeGreaterThan(1);
    });

    it('captures rejections per item without aborting the batch', async () => {
        const mapper = vi.fn(async (n: number) => {
            if (n === 2) throw new Error('boom');
            return n;
        });
        const results = await mapWithConcurrency([1, 2, 3], 2, mapper);
        expect(results[0]).toEqual({ status: 'fulfilled', value: 1 });
        expect(results[1].status).toBe('rejected');
        expect(results[1].reason).toBeInstanceOf(Error);
        expect(results[2]).toEqual({ status: 'fulfilled', value: 3 });
        // All items were attempted despite the middle failure.
        expect(mapper).toHaveBeenCalledTimes(3);
    });

    it('returns an empty array for empty input', async () => {
        const mapper = vi.fn();
        const results = await mapWithConcurrency([], 4, mapper);
        expect(results).toEqual([]);
        expect(mapper).not.toHaveBeenCalled();
    });

    it('clamps a non-positive concurrency to 1', async () => {
        let inFlight = 0;
        let peak = 0;
        await mapWithConcurrency([1, 2, 3], 0, async () => {
            inFlight += 1;
            peak = Math.max(peak, inFlight);
            await new Promise((r) => setTimeout(r, 1));
            inFlight -= 1;
        });
        expect(peak).toBe(1);
    });
});
