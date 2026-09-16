/**
 * CoWork retirement — the 410 guard is the single owner of "CoWork is gone".
 *
 * `routes/auth.ts` registers `coworkGone` for `/cowork` and `/jitsi-token`
 * before any handler, so these tests pin the contract that route registration
 * relies on: a terminal HTTP 410 with a stable code, and no `next()` call
 * (which would let a legacy handler run).
 *
 * Registry-level test rather than a route test: mounting the auth router would
 * pull in express, the MySQL pool and every other auth route for one branch.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  coworkGone,
  COWORK_RETIRED_CODE,
  COWORK_RETIRED_MESSAGE,
} from '../utils/coworkDeprecated.js';

function makeResponse() {
  const state: { status: number | null; body: unknown } = { status: null, body: null };
  const res = {
    status(code: number) {
      state.status = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  };
  return { res, state };
}

describe('coworkGone', () => {
  it('terminates the request with HTTP 410 Gone', () => {
    const { res, state } = makeResponse();
    const next = vi.fn();

    coworkGone({} as never, res as never, next as never);

    expect(state.status).toBe(410);
  });

  it('returns the deprecation code so clients can detect the retirement', () => {
    const { res, state } = makeResponse();

    coworkGone({} as never, res as never, vi.fn() as never);

    expect(state.body).toEqual({
      error: COWORK_RETIRED_MESSAGE,
      code: COWORK_RETIRED_CODE,
    });
  });

  it('never calls next(), so no legacy CoWork or Jitsi handler runs', () => {
    const { res } = makeResponse();
    const next = vi.fn();

    coworkGone({} as never, res as never, next as never);

    expect(next).not.toHaveBeenCalled();
  });
});
