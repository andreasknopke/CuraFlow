/**
 * CuraFlow — CoWork feature status
 *
 * @deprecated CoWork (Jitsi-based video/voice support sessions) is retired.
 * There is no Jitsi server anymore and the feature will not be continued.
 *
 * This constant is the single owner of the "CoWork is off" decision. The
 * widget early-returns on it, so a future re-mount of `<CoWorkWidget />`
 * stays inert instead of silently firing API calls and loading an iframe.
 *
 * The backend counterpart is `server/utils/coworkDeprecated.ts`, which
 * answers every `/api/auth/cowork*` and `/api/auth/jitsi-token` request
 * with HTTP 410 Gone.
 *
 * @module lib/coworkStatus
 */

export const COWORK_ENABLED: boolean = false;
