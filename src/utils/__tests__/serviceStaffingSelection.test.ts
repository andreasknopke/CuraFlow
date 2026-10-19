import { describe, expect, it } from 'vitest';

import { UNASSIGNED_SELECTION, resolveSingleSelectAction } from '@/utils/serviceStaffingSelection';

describe('resolveSingleSelectAction', () => {
    it('removes when the explicit unassigned entry is picked', () => {
        expect(resolveSingleSelectAction(UNASSIGNED_SELECTION, 'doctor-anna')).toBe('remove');
    });

    it('removes when the already assigned doctor is clicked again', () => {
        expect(resolveSingleSelectAction('doctor-anna', 'doctor-anna')).toBe('remove');
    });

    it('assigns when another doctor is picked', () => {
        expect(resolveSingleSelectAction('doctor-bruno', 'doctor-anna')).toBe('assign');
    });

    it('assigns when the cell is empty', () => {
        expect(resolveSingleSelectAction('doctor-anna', null)).toBe('assign');
    });
});
