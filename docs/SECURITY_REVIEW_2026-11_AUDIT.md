# CuraFlow — Security Audit Report (run-1)

- **Repo:** andreasknopke/CuraFlow
- **Source ref:** `b8c1e36e7d567f5abc175fc42085da22eadab768`
- **Profile:** standard
- **Method:** source-only. No OS-enforced sandbox was available, so **no target code was executed** and no network probing was performed. Every record is derived from source reading.
- **Prior runs:** `docs/SECURITY_REVIEW_SYSTEM.md` (S1–S13) and `docs/SECURITY_REVIEW_ADMIN_PERMISSIONS.md` (F1–F6) were read first. Fixed root causes are not re-reported; findings below are defects that remain, bypasses of those fixes, or new surfaces.

## Status: remediated

Every finding below was fixed on `master` in `f48de84` (source) and covered by
`07fc679` (regression tests). Line numbers describe the audited ref
`b8c1e36`, not the current tree. Three behaviour changes came with the fixes:

- `POST /api/admin/tools` destructive actions now require a configured
  super-admin, not just `can_manage_system`.
- Re-binding an already-enabled TOTP factor requires the current code;
  lost-device recovery is an administrative reset.
- A password change revokes every other session of the account.

## Coverage statement

Reviewed inline: `server/index.ts`, `server/routes/{auth,admin,dbProxy,atomic,master,workplaceLinks,certificates,voice,holidays}.ts`, `server/utils/{permissions,tenantAccess,dbAccessGuard,twoFactor,totp,trustedDevice,crypto}.ts`, `server/repos/*`. Delegated hunter output for the authorization/tenant and integrations/SSRF waves was lost mid-run and is **not** reflected here; those areas rest on the parent's own review only. This is partial coverage, not an exhaustion of the target.

## Findings

### H1 — `PATCH /api/auth/users/:userId` escalates tenant scope to "all tenants"
`server/routes/auth.ts:1407` allows `allowed_tenants` as a writable field; `:1472` applies the granter permission clamp only when `data.role === 'admin'` is *submitted*. No `checkTenantGrant` (unlike `/register`, `:826`) and no self-target guard. `parseAllowedTenants` (`server/utils/tenantAccess.ts:30-50`) maps `null | '' | []` to `fullAccess: true`. A `can_manage_users` admin of one tenant PATCHes their own row with `allowed_tenants: []` and then `/activate-tenant/:id` on any tenant.
**Fix:** run every `allowed_tenants` write through `checkTenantGrant(value, granterAllowedTenants)`; clamp `permissions` based on the *target row* becoming admin, not on the submitted `role`; reject self-edits of `role`/`permissions`/`allowed_tenants`.

### H2 — User-administration routes never scope the target
`server/routes/auth.ts:1552` (DELETE), `:1583` (reset-password), `:1394` (PATCH) check only the actor's permission. `isUserVisibleToGranter` is used only in the list at `:1385`. `denySuperAdmin` is applied only at `:738`. Result: an admin of tenant A can rewrite `email` + `password` of any account (including a super-admin) and log in as them, or hard-delete and reset foreign-tenant accounts.
**Fix:** apply `isUserVisibleToGranter(actorAllowedTenants, target.allowed_tenants)` to PATCH/DELETE/reset; add `denySuperAdmin()` to destructive and credential-writing user operations; require step-up for email/password changes.

### H3 — `/api/admin/tools` authorizes from the JWT claim only
`server/routes/admin.ts:62-84` performs an inline `jwt.verify` and `user.role !== 'admin'` check. It is mounted at `:62`, i.e. **before** `router.use(authMiddleware)` (`:421`) and `router.use(requirePermission('can_manage_system'))` (`:422`). Actions include `export_mysql_as_json` (`:159`, full dump of master *or* tenant DB), `wipe_database` (`:338`, `DELETE` from every table except account tables), `generate_db_token` (`:93`, returns a token that decrypts to the **master** DB credentials), `repair`, `check`, `encrypt_db_token`. Because the role comes from a 24 h token and `req.db` falls back to the master pool when no `x-db-token` is sent, a deactivated, demoted, or permission-stripped admin retains master-DB dump/wipe/credential-minting for up to 24 h — the S7 class that `requirePermission` fixed everywhere else.
**Fix:** delete the inline check and rely on `router.use(authMiddleware)` + `requirePermission('can_manage_system')` (plus `requireSuperAdmin()` for `export_mysql_as_json`, `wipe_database`, `generate_db_token`), or move `/tools` below `:421`.

### M4 — `/api/db` accepts a pending-2FA token as a session
`server/routes/dbProxy.ts:424-437` verifies the JWT inline and assigns `creq.user` without rejecting `twofactor_pending === true`. `authMiddleware` (`server/routes/auth.ts:250-256`) and both admin inline checks do reject it. A caller holding the password plus a tenant `db_token` (handed to every browser session) can read/write through `/api/db` without completing the second factor.
**Fix:** reuse `authMiddleware`, or add the `twofactor_pending` rejection to the inline verify.

### M5 — 2FA can be re-bound without re-authentication
`server/routes/auth.ts:701-713` → `startTotpSetup` (`server/utils/twoFactor.ts:88-91`) unconditionally `UPDATE app_users SET totp_secret = ?`, then `verify-setup` enables it. No current TOTP, no password, and `denySuperAdmin` is applied to `/2fa/disable` (`:738`) but not here. A stolen session can swap the factor to an attacker-known secret, locking the victim out and defeating the "super-admins always present a second factor" rule.
**Fix:** when `totp_enabled = 1`, require a valid current TOTP or the current password before re-enrolment, and add `denySuperAdmin()`.

### M6 — No attempt limit on `/api/auth/2fa/verify-login`
`server/routes/auth.ts:574-661` has no per-user or per-token counter; `server/utils/totp.ts:101-122` accepts a 6-digit code across ±1 step with no replay state. `/api/auth/login` gets `authLimiter` (30/15 min, `skipSuccessfulRequests: true`), but a 200 "2FA pending" is a *successful* login, so pending tokens can be minted at the general 800/min rate and each 5-minute token allows unlimited code guesses. Email codes do have `MAX_ATTEMPTS = 5` (`server/utils/twoFactorEmail.ts:14`); TOTP does not.
**Fix:** persist an attempt counter per user and lock after N failures; persist the last accepted time-step; mount `authLimiter` on `2fa/verify-login` and `2fa/send-email-code`.

### M7 — `activate-tenant` mutates global state
`server/routes/auth.ts:1727` runs `UPDATE db_tokens SET is_active = FALSE` with no `WHERE`, then activates one row. Any authenticated user with access to one tenant therefore changes the default active tenant for **every** request that omits `x-db-token`. `server/routes/admin.ts:1699` has the same statement but is at least behind `can_manage_system` and audit-logged.
**Fix:** tenant selection belongs to the session/client; if a server-side default is truly required, scope it per user and audit-log the change (`auth.ts` currently logs only a `console.log`).

### M8 — Sessions are not revocable
`TOKEN_EXPIRY = '24h'` (`server/routes/auth.ts:49`); `authMiddleware` (`:237-262`) verifies the signature only — no `is_active`, no token version; `/logout` is audit-only. A deactivated or demoted user, or a stolen token after a password change, stays valid for up to 24 h on every route that relies on `authMiddleware` alone (`/api/auth/me`, `/api/schedule`, `/api/staff`, `/api/certificates`, `/api/db`, …).
**Fix:** add a `token_version` (or `password_changed_at`) claim checked in `authMiddleware`, or short-lived access tokens with refresh; check `is_active` centrally.

### M9 — `migrate-users` returns the shared default password in the response
`server/routes/admin.ts:936` returns `defaultPassword: process.env.CURAFLOW_MIGRATE_DEFAULT_PASSWORD` in the JSON body. The endpoint does correctly require the env var (no hardcoded password) and `bcrypt` cost 10, but every migrated account shares that password and it is echoed to the caller (and to any proxy/APM that records bodies). `:853-873` further hardcodes real staff names and e-mail addresses (PII) in source.
**Fix:** never return the password; delete the fixture roster (or move it to an operator-supplied file) and generate per-user random passwords with forced reset.

### L10 — Unauthenticated `/api/auth/verify` echoes the decoded payload
`server/routes/auth.ts:1745-1757`: no auth, returns `{ valid, payload }` including `sub`, `email`, `role`, `doctor_id`.
**Fix:** remove the endpoint or require `authMiddleware` and return `{ valid: true }` only.

### L11 — `/api/admin/wish-reminder/check` uses the same stale-JWT gate
`server/routes/admin.ts:1951-1967`, same pattern as H3, mounted after `:422` but with its own inline check that shadows it. Triggers outbound reminder e-mails.
**Fix:** delete the inline check.

### L12 — TOTP codes are replayable within the acceptance window
`server/utils/totp.ts:101-122`; no `last_used_step` column exists (`server/utils/masterMigrations.ts:80-81`). An observed code is reusable for up to ~90 s.

### L13 — Trusted-device expiry fails open; admin reset does not revoke
`server/utils/trustedDevice.ts:154-155`: `expires && !Number.isNaN(...) && …` means a NULL or unparsable `expires_date` never expires. `server/routes/auth.ts:1583-1618` (admin reset) does not call `revokeAllTrustedDevices`, unlike self-service change (`:1335`) and 2FA disable (`:759`).

### L14 — Login timing oracle
`server/routes/auth.ts:411-444`: the bcrypt comparison runs only when the row exists; the response text is identical, so latency distinguishes a known address from an unknown one.

### L15 — Raw voice command text is logged
`server/routes/voice.ts:24` `console.log('Voice command received:', command)`. Command text can contain staff names, patients, or shift details (PHI/PII) and is written to stdout/log aggregation.

### L16 — CORS preflight reflects any origin with credentials
`server/index.ts:549-553` uses `origin: true` + `credentials: true` while the real middleware (`:555-576`) rejects unknown origins. Not directly exploitable (tokens are header-based, not cookies), but the preflight policy does not match the enforced policy and `*.railway.app` is trusted by suffix.

### L17 — Hardcoded fallback HMAC secret for certificate tokens
`server/routes/certificates.ts:113-115` falls back to the literal `'curaflow-certificate-analysis-dev'` when `JWT_SECRET`/`AUTH_SECRET` are unset, so analysis-approval and reminder tokens become forgeable in that misconfiguration line. Note `crypto.ts` already fails closed when `JWT_SECRET` is missing, so this is only reachable if `AUTH_SECRET`-only deployments exist.
**Fix:** throw instead of falling back.

### L18 — Unescaped `full_name` in transactional e-mail HTML
`server/utils/twoFactorEmail.ts:63-83` and the temp-password mail (`server/routes/auth.ts:380-397`) interpolate an admin/user-controlled `full_name` into raw HTML. Spoofed content inside a trusted-sender mail; no browser execution in the app origin.

## Verified as not vulnerable (spot checks)

- `requirePermission` / `requireSuperAdmin` / `checkAdminPermission` read role, `is_active` and permissions from the master DB row and fail closed (`server/utils/permissions.ts:270-360, 456-490`) — the S7 root cause is fixed on every route that uses them.
- `dbProxyDenialReason` (`server/utils/dbAccessGuard.ts:44-57`) blocks the master pool and `app_users`/`db_tokens`; identifiers are validated before interpolation; values are parameterized. The dynamic `UPDATE … SET ${fields.join(', ')}` sites (`groups.ts:1155`, `workplaceLinks.ts:199`, `rotations.ts:1540`, `master.ts:2246/3204/3333`) build only from hardcoded column names.
- Reminder links no longer embed a `db_token` (S3): `createReminderToken` / `verifyReminderToken` bind `{tenantId, doctorId, qualifications, exp}` and `/reminders/resolve` re-checks ownership.
- `ensureCanAccessDoctor` (`certificates.ts:91-97`) pins non-admins to their own `doctor_id`, so the approval token not binding a doctor is not exploitable.
- Certificate ops use `crypto.randomBytes(32)` tokens, `AES-256-GCM` at rest, and no hardcoded passwords outside tests/`.example` placeholders.
- `/api/wish-ack` tokens are 32 random bytes (`server/utils/wishReminder.ts:144`) — unauthenticated state change by unguessable token only.
- `/api/master` requires `authMiddleware` + `can_manage_master_data` at router level (`master.ts:62-63`).
- `/api/workplace-links/visible-links` cross-tenant name/time exposure is the documented design and requires an admin-configured link.
- Holiday lookup is public by design and cached 10 min; tisoware hosts come from env, not user input (no SSRF).
