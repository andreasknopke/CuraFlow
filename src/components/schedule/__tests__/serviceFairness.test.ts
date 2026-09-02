/**
 * Golden tests for the service-fairness owner (serviceFairness.ts) — the one
 * definition of the 4-week FG/BG/weekend counting shared by the AutoFill engine
 * and the ScheduleBoard preview.
 *
 * These pin the behaviour that previously diverged between the two call-sites:
 *  - FG/BG classification by service_type (authoritative), with a legacy
 *    order-based fallback only when no service_type is set;
 *  - weekends counted for foreground services only.
 */
import { describe, expect, it } from 'vitest';

import {
    classifyServicePositions,
    computeServiceHistory,
    computeFourWeekWindow,
} from '../serviceFairness';

describe('classifyServicePositions', () => {
    it('classifies by service_type when present (1=FG, 2=BG)', () => {
        const c = classifyServicePositions([
            { name: 'Früh', category: 'Dienste', order: 2, service_type: 1 },
            { name: 'Spät', category: 'Dienste', order: 1, service_type: 2 },
            { name: 'Station', category: 'Stammdaten' },
        ]);
        expect(c.getServiceType('Früh')).toBe('fg');
        expect(c.getServiceType('Spät')).toBe('bg');
        expect(c.getServiceType('Station')).toBe('other');
    });

    it('falls back to order convention only when no service_type is set', () => {
        const c = classifyServicePositions([
            { name: 'A', category: 'Dienste', order: 1 },
            { name: 'B', category: 'Dienste', order: 2 },
        ]);
        expect(c.getServiceType('A')).toBe('fg');
        expect(c.getServiceType('B')).toBe('bg');
    });

    it('service_type wins over order (preview mirrors engine decision)', () => {
        // Order would say A=FG (order 1), but service_type says A=BG.
        const c = classifyServicePositions([
            { name: 'A', category: 'Dienste', order: 1, service_type: 2 },
            { name: 'B', category: 'Dienste', order: 2, service_type: 1 },
        ]);
        expect(c.getServiceType('A')).toBe('bg');
        expect(c.getServiceType('B')).toBe('fg');
    });
});

describe('computeFourWeekWindow', () => {
    it('spans three weeks before the first date through the last date', () => {
        const { windowStartStr, windowEndStr } = computeFourWeekWindow([
            '2026-03-09',
            '2026-03-15',
        ]);
        expect(windowStartStr).toBe('2026-02-16'); // 21 days before 2026-03-09
        expect(windowEndStr).toBe('2026-03-15');
    });
});

describe('computeServiceHistory', () => {
    const classification = classifyServicePositions([
        { name: 'Früh', category: 'Dienste', order: 1, service_type: 1 },
        { name: 'Spät', category: 'Dienste', order: 2, service_type: 2 },
    ]);

    it('counts fg/bg within the window and ignores out-of-window shifts', () => {
        const history = computeServiceHistory(
            [
                { doctor_id: 'd1', position: 'Früh', date: '2026-03-02' },
                { doctor_id: 'd1', position: 'Spät', date: '2026-03-03' },
                { doctor_id: 'd1', position: 'Früh', date: '2026-01-01' }, // out of window
            ],
            classification,
            '2026-03-01',
            '2026-03-08',
        );
        expect(history.d1).toEqual({ fg: 1, bg: 1, weekend: 0 });
    });

    it('counts weekends for foreground services only', () => {
        // 2026-03-07 is a Saturday, 2026-03-08 a Sunday.
        const history = computeServiceHistory(
            [
                { doctor_id: 'd1', position: 'Früh', date: '2026-03-07' }, // Sat FG → weekend
                { doctor_id: 'd1', position: 'Spät', date: '2026-03-08' }, // Sun BG → no weekend
            ],
            classification,
            '2026-03-01',
            '2026-03-08',
        );
        expect(history.d1).toEqual({ fg: 1, bg: 1, weekend: 1 });
    });

    it('ignores preview shifts and shifts without a doctor', () => {
        const history = computeServiceHistory(
            [
                { doctor_id: 'd1', position: 'Früh', date: '2026-03-02', isPreview: true },
                { doctor_id: null, position: 'Früh', date: '2026-03-03' },
            ],
            classification,
            '2026-03-01',
            '2026-03-08',
        );
        expect(history).toEqual({});
    });
});

describe('anti-divergence contract', () => {
    it('engine and preview share one classification so FG/BG agree', () => {
        // The old preview used order (first=FG); the engine used service_type.
        // With the shared owner both derive FG/BG identically from service_type.
        const workplaces = [
            { name: 'Nacht', category: 'Dienste', order: 1, service_type: 2 },
            { name: 'Tag', category: 'Dienste', order: 2, service_type: 1 },
        ];
        const c = classifyServicePositions(workplaces);
        const shifts = [
            { doctor_id: 'd1', position: 'Tag', date: '2026-03-02' },
            { doctor_id: 'd1', position: 'Nacht', date: '2026-03-03' },
        ];
        const history = computeServiceHistory(shifts, c, '2026-03-01', '2026-03-08');
        // Tag is FG (service_type 1), Nacht is BG (service_type 2) — regardless of order.
        expect(history.d1).toEqual({ fg: 1, bg: 1, weekend: 0 });
    });
});
