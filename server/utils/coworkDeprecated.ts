/**
 * CoWork / Jitsi endpoints — DEPRECATED.
 *
 * CoWork (Jitsi-based video/voice support sessions) is retired: there is no
 * Jitsi server anymore and the feature will not be continued. Every route
 * under `/api/auth/cowork*` and `/api/auth/jitsi-token` is answered with
 * HTTP 410 Gone so old clients fail loudly instead of waiting on a dead
 * video backend.
 *
 * The former handlers are kept below in `routes/auth.ts` as a reference
 * implementation and are intentionally unreachable. The `CoWorkInvite` table
 * is left in place (never dropped) to avoid touching production data.
 *
 * Frontend counterpart: `src/lib/coworkStatus.ts` (`COWORK_ENABLED = false`).
 *
 * @module utils/coworkDeprecated
 */

import type { Request, Response, NextFunction } from 'express';

export const COWORK_RETIRED_CODE = 'cowork_retired';

export const COWORK_RETIRED_MESSAGE =
  'CoWork wurde abgeschaltet und ist nicht mehr verfuegbar. Bitte wenden Sie sich an Ihren Administrator.';

/**
 * Express middleware that terminates every request to a retired CoWork or
 * Jitsi endpoint with HTTP 410 Gone.
 */
export function coworkGone(_req: Request, res: Response, _next: NextFunction): void {
  res.status(410).json({
    error: COWORK_RETIRED_MESSAGE,
    code: COWORK_RETIRED_CODE,
  });
}
