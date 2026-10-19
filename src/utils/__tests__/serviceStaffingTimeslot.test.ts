import { describe, expect, it } from 'vitest';

import { decideTimeslotPrompt } from '@/utils/serviceStaffingTimeslot';

const timeslots = [
    { id: 'frueh' },
    { id: 'spaet' },
];

describe('decideTimeslotPrompt', () => {
    it('asks for a window when a new entry is created on a Dienst with several windows', () => {
        expect(decideTimeslotPrompt(true, timeslots)).toEqual({ kind: 'ask', timeslotId: null });
    });

    it('presets the only window without asking', () => {
        expect(decideTimeslotPrompt(true, [{ id: 'nacht' }]))
            .toEqual({ kind: 'preset', timeslotId: 'nacht' });
    });

    it('does not ask for a Dienst without windows', () => {
        expect(decideTimeslotPrompt(true, [])).toEqual({ kind: 'none', timeslotId: null });
    });

    it('never asks when an existing entry is updated', () => {
        expect(decideTimeslotPrompt(false, timeslots)).toEqual({ kind: 'none', timeslotId: null });
        expect(decideTimeslotPrompt(false, [{ id: 'nacht' }]))
            .toEqual({ kind: 'none', timeslotId: null });
    });

    it('does not ask when removing an entry', () => {
        expect(decideTimeslotPrompt(false)).toEqual({ kind: 'none', timeslotId: null });
    });
});
