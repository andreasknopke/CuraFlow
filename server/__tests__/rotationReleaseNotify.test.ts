/**
 * Wer erfährt von einer Freigabe?
 *
 * Nimmt eine Station den Springer in einen eigenen Dienst, wird die
 * Pool-Zuweisung freigegeben. Der Mitarbeiter sieht den Einsatz danach nur noch
 * über seinen persönlichen Pfad (`/my-assignments`). Damit sein Wochenplan ohne
 * Neuladen nachzieht, muss das Realtime-Event auch seine Accounts treffen.
 *
 * Der Springer kann in `rotation_assignment.employee_id` als `Doctor.id` des
 * Pool-Mandanten **oder** als zentrale `Employee.id` (Joker) stehen.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  masterExecute: vi.fn(),
}));

vi.mock('../index.js', () => ({ db: { execute: state.masterExecute } }));
vi.mock('../routes/auth.js', () => ({
  authMiddleware: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import { resolveEmployeeUserIds } from '../routes/rotations.js';

const masterDb = { execute: state.masterExecute } as never;

beforeEach(() => {
  state.masterExecute.mockReset();
});

describe('resolveEmployeeUserIds', () => {
  it('finds the account behind a pool Doctor id', async () => {
    state.masterExecute.mockResolvedValueOnce([[{ id: 'user-1' }], []]);

    const ids = await resolveEmployeeUserIds(masterDb, 'pool-doctor-7');

    expect(ids).toEqual(['user-1']);
    const [sql, params] = state.masterExecute.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/FROM app_users/);
    expect(sql).toMatch(/EmployeeTenantAssignment/);
    expect(params).toEqual(['pool-doctor-7', 'pool-doctor-7']);
  });

  it('deduplicates accounts that match both id shapes', async () => {
    state.masterExecute.mockResolvedValueOnce([[{ id: 'user-1' }, { id: 'user-1' }], []]);

    expect(await resolveEmployeeUserIds(masterDb, 'emp-central-3')).toEqual(['user-1']);
  });

  it('asks nobody when the assignment carries no employee', async () => {
    expect(await resolveEmployeeUserIds(masterDb, null)).toEqual([]);
    expect(await resolveEmployeeUserIds(masterDb, '')).toEqual([]);
    expect(state.masterExecute).not.toHaveBeenCalled();
  });

  it('does not break the release when the lookup fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.masterExecute.mockRejectedValueOnce(new Error('schema drift'));

    expect(await resolveEmployeeUserIds(masterDb, 'pool-doctor-7')).toEqual([]);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });
});
