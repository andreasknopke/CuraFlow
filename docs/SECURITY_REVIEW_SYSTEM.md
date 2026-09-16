# Security Review — Whole System (CuraFlow)

**Scope:** Full backend (`server/`) — auth, multi-tenant DB proxy, file upload, external integrations (email, Tisoware/PHP-ODBC, PPUGV/phpMyAdmin, OpenAI), realtime, plus global middleware (CORS, rate limiting, helmet). The admin permission-model issues are documented separately in [`SECURITY_REVIEW_ADMIN_PERMISSIONS.md`](./SECURITY_REVIEW_ADMIN_PERMISSIONS.md) and are referenced here where they compound.
**Reviewer:** Claude Code (automated static review)
**Date:** 2026-07-08
**Method:** Source review of the affected files; manual trace of data flow from request to SQL / FS / subprocess / network. No dynamic exploitation performed.
**Overall:** The high-risk mechanisms are sound in shape (parameterized values, MIME allowlists, subprocess-via-stdin with no shell, static-file safety). The systemic weaknesses are **trust boundaries**: the server trusts client-supplied identifiers, client-supplied tenant tokens, and the JWT's `role` field in places where authoritative DB state should be consulted. Several of these chain with the permission-model findings into end-to-end exploit paths.

> **Status (updated 2026-08-03):** Items marked ✅ Fixed below have been remediated in code. Items still listed without ✅ remain open as of this date. See "Status legend" at the end of this document.

> **Credential logging (not a numbered finding):** ✅ Fixed — server code no longer prints secrets to stdout/logs:
> - `server/utils/crypto.js` no longer logs the `JWT_SECRET` SHA-256 hash prefix (`getEncryptionKey()`/`encryptToken()`), and no longer logs the **full raw `db_token`** on parse failure (`parseDbToken()` — a `db_token` decrypts to DB connection credentials, so `console.error('Token was (full):', token)` was a full-credential leak). Safe diagnostics (the error `.message` and the legacy-token warning) are retained.
> - `server/migrateUsers.js` no longer `console.log`s the plaintext default password `CuraFlow2026!` to stdout at the end of the migration. (The password literal itself remains in source under S11, pending the credential-rotation/env-var decision — this change only stops it from being emitted into logs. `server/runMigration.js` carries the same leak but is a pre-existing truncated/broken script on `master` and is left untouched.)

Severity legend: **HIGH** (exploitable, real-world impact), **MEDIUM** (exploitable under conditions / defence-in-depth gap), **LOW** (hardening / accepted risk worth recording).

---

## Finding S1 — SQL injection via unsanitized table identifier in `/api/db`

**Severity:** HIGH — ✅ **Closed (2026-07-29) — structural fix complete (Phase 1)**
> S1 is structurally closed. Every dynamic-identifier SQL site in `dbProxy.js` and `atomic.js` now routes through the Kysely adapter (`server/utils/db.js`, `createKysely` + mysql2/promise callback bridge), so table names, column names, sort fields, and **filter keys** are escaped centrally — a backtick in any of them can no longer break out of the identifier context. `assertValidIdentifier` at the route entries remains as defence-in-depth. Migrated across Phase 1 PRs 1.0–1.5: `getValidColumns`, generic create (`insertRow`), update/delete/read-back (`updateRow`/`deleteRow`/`selectRow`), list/filter/get (`filterRows` — closed the filter-key hole), `atomic.js`'s 5 helpers (closed atomic's filter-key hole), and `bulkCreate` (`bulkInsert` via `kysely.transaction().execute`). The per-PR grep gate now shows **zero** `${tableName}`/`${key}` interpolation in either route.
**Location:** `server/routes/dbProxy.js` — `tableName = entity || table` (line 681), interpolated into backtick-quoted SQL at lines ~844, 915, 1042/1056, 1189/1202, 1216, 1258, 1261; `getValidColumns` `SHOW COLUMNS FROM \`{tableName}\`` (line 111).

### Root cause
The unified DB proxy accepts `entity`/`table` from the request body and interpolates it verbatim into SQL identifiers:

```js
const tableName = entity || table;                 // user-controlled, no validation
...
const sql = `INSERT INTO \`${tableName}\` (\`${keys.join('`,`')}\`) VALUES (${placeholders})`;
```

`tableName` is only checked for non-emptiness (line 716). It is **never** validated against an allowlist, a `SHOW TABLES` result, or an identifier regex, and backticks inside it are never escaped. mysql2 prepared statements parameterize **values**, not identifiers, so a backtick in `tableName` breaks out of the identifier context.

Column names *are* protected: `getValidColumns` fetches real columns via `SHOW COLUMNS`, then user keys are filtered to that set (lines 1045–1047, 1192–1194), so column names cannot break out. The table name is the gap.

### Mitigating factors (already present)
- `multipleStatements` is **not enabled** on any pool (`server/index.js:252`, `:309`; `server/utils/mysqlConfig.js`), so classic multi-statement injection (`...; DROP TABLE ...`) is blocked by the driver — the injected payload must be a single statement.
- `create`/`update`/`delete`/`bulkCreate` require a valid JWT of **any** role (public-read bypass only covers `list`/`filter`/`get`). So exploitation requires authentication, not anonymity.
- Write paths on protected tables are additionally gated by the permission guards (see the separate permission review) — but those gates run *before* `tableName` is used in SQL and do not sanitize it, so a non-protected table like `Doctor` is injectable by any authenticated user.

### Failure scenario
1. Attacker authenticates as any user (lowest-friction: a read-only or freshly-registered tenant user — the public-read bypass does not apply to writes, but writes still only need a valid token).
2. `POST /api/db` body: `{ "action": "filter", "entity": "Doctor\\` WHERE 1=1 UNION SELECT id,email,password_hash,1,2,3,4,5,6,7,8 FROM app_users-- " }`.
3. `tableName` is interpolated into `SELECT * FROM \`Doctor\` WHERE 1=1 UNION SELECT … FROM app_users-- \``. Because column filtering calls `getValidColumns` first via `SHOW COLUMNS FROM \`{...}\``, even that statement runs attacker-controlled SQL against `information_schema` / `app_users`.
4. Result: **credential hash exfiltration** (`app_users.password_hash`) and arbitrary **read** of any table in the (tenant or master) pool the connection can reach. Master-pool writes (`app_users`, `db_tokens`) are reachable when no `X-DB-Token` is sent.

### Proposed remedy
Validate `tableName` (and any interpolated column/identifier) against an allowlist or an identifier regex **before** any SQL construction, and reject otherwise:

```js
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
if (!tableName || !IDENT.test(tableName)) {
  return res.status(400).json({ error: 'Invalid table name' });
}
// Optionally confirm the table exists in this pool:
// const [rows] = await dbPool.execute('SHOW TABLES LIKE ?', [tableName]);
// if (!rows.length) return res.status(404)...
```
Apply the same identifier check everywhere a name is interpolated (`server/routes/atomic.js`, `server/routes/admin.js`, `server/routes/master.js`, `server/utils/schema.js`, `server/utils/masterMigrations.js`). This is the single highest-impact fix in this review.

---

## Finding S2 — Multi-tenant isolation trusts the `X-DB-Token` header with no per-user authorization

**Severity:** HIGH — ✅ **Fixed (2026-07-29)**
**Location:** `server/index.js` `tenantDbMiddleware` (lines 342–398) and `getTenantDb` (lines 290–333); token list / authorization in `server/routes/auth.js` `/my-tenants` (lines 664–714).

### Fix applied
`tenantDbMiddleware` now re-checks tenant authorization server-side on every per-tenant (custom-pool) request. After resolving `req.db`, it resolves the presented token to its `db_tokens.id` via the existing `resolveTenantIdFromToken` helper, loads the authenticated user's `allowed_tenants`, and returns **403** when the tenant id is not in that list. Semantics mirror `/my-tenants` exactly: empty/null `allowed_tenants` ⇒ full access; the master pool (no token) is bypassed. The check is **fail-open on lookup error** — because this middleware runs on every tenant request, a transient master-DB error must not lock out all tenant traffic.

### Root cause
`tenantDbMiddleware` resolves the tenant connection pool purely from the request's `X-DB-Token` header:

```js
const dbToken = req.headers['x-db-token'];
req.db = getTenantDb(dbToken);          // no check against req.user.allowed_tenants
```

`parseDbToken(token)` decrypts to raw DB credentials (`host/user/password/database`); whoever presents a valid token is routed to that tenant's database. The **only** authorisation that a user may use a given tenant happens client-side — `/my-tenants` returns the filtered token list and the frontend picks one. The backend never re-checks that the presented token corresponds to a tenant the authenticated user is allowed to access.

A user with `allowed_tenants = ['tenantA']` who obtains (by any means) the token for `tenantB` is silently routed to `tenantB`'s database and can read/write its schedule, doctors, and qualification data.

### Failure scenario
1. `db_token` values are not treated as pure secrets in all paths — see S3 (tokens embedded in email links). A user who captures another tenant's token (shared link, proxy log, referer header, leaked support message) can present it in their own `X-DB-Token`.
2. Because `tenantDbMiddleware` does not consult `app_users.allowed_tenants`, the server happily routes the request to the foreign tenant. All downstream route handlers operate on `req.db` (the foreign pool) with the attacker's own identity — no further tenant check exists in most handlers (a few do re-scope by `req.user`, but the bulk do not).
3. Result: **cross-tenant data access** — a user reads/writes another hospital's schedule.

### Proposed remedy
Enforce tenant authorization server-side, not just client-side:

```js
// in tenantDbMiddleware, after resolving req.db from the token:
if (req.isCustomDb && req.user) {
  const tokenRow = await tokenRowFor(dbToken);           // map token -> tenant id
  const allowed = await userAllowedTenants(req.user.sub); // from app_users
  const hasFull = !allowed || allowed.length === 0;
  if (!hasFull && !allowed.includes(tokenRow.id)) {
    return res.status(403).json({ error: 'Tenant access denied' });
  }
}
```
(Introduce a `db_tokens.id`/token map or a signed claim binding the token to allowed users.) Until then, treat every `db_token` as a capability that must be protected (see S3) and rotate on suspicion of leak.

---

## Finding S3 — Tenant `db_token` embedded in email reminder links (URL-based credential leak)

**Severity:** MEDIUM — ✅ **Fixed (2026-08-03)**
**Location:** `server/routes/certificates.ts` `buildCertificateReminderLink` and `POST /api/certificates/reminders/resolve`; `src/pages/CertificateUpload.tsx`; `src/api/client.ts`.

### Fix applied
Reminder links no longer carry the raw tenant `db_token`. Instead, `buildCertificateReminderLink` mints an HMAC-signed token (`rt` query parameter) bound to `{ tenantId, doctorId, qualificationIds[], iat, exp }` with a 14-day TTL. The token is verified by the new `POST /api/certificates/reminders/resolve` endpoint, which requires authentication and confirms the caller is either an admin or the doctor profile owner linked to the reminder. The endpoint returns only the tenant id and qualification ids; the frontend activates the tenant through the normal `/my-tenants` → `activate-tenant` flow, and `tenantDbMiddleware` (S2) re-checks `allowed_tenants` on every subsequent tenant request. A leaked reminder link therefore grants no database capability.

### Root cause (historical)
The certificate-reminder email previously embedded the current tenant's `db_token` as a URL query parameter:

```js
if (req.dbToken) {
  url.searchParams.set('db_token', req.dbToken);   // raw tenant DB credential in a link
}
```
The generated link was sent by email (`POST /api/certificates/reminders/send`). A `db_token` decrypts to DB connection credentials (see S2); placing it in a URL exposed it to: mail transport/logs, the recipient's browser history, `Referer` headers on any off-site resource the page loads, and reverse-proxy/access logs.

### Failure scenario (now blocked)
1. Admin triggers reminders; a forwarded email or browser history now contains `https://app/certificate-upload?rt=<signed-token>`.
2. The signed token alone is useless without the app secret; resolving it also requires authentication and ownership of the linked doctor profile.
3. Even after resolution, the tenant is activated only if the user is in `allowed_tenants` (S2), so a captured link cannot route an attacker to a foreign tenant's database.

### Proposed remedy (implemented)
Do not carry the `db_token` in user-facing links. Issue a short-lived, signed, single-purpose token that resolves to (user → tenant → upload page) server-side, with tenant resolution done after authentication:

```js
// mint: HMAC-signed { doctor_id, qualification_ids[], tenant_id, exp }
// link: /certificate-upload?rt=<token>
// server: POST /reminders/resolve verifies signature/expiry and ownership, returns tenant_id + qualification_ids.
```

---

## Finding S4 — SSE/JWT authentication via `?access_token=` query parameter

**Severity:** LOW
**Location:** `server/routes/auth.js` `resolveAuthPayload` (lines 37–48), used by `streamAuthMiddleware` (lines 50–58).

### Root cause
The Server-Sent-Events stream authenticates by accepting the JWT in the URL:

```js
if (typeof req.query?.access_token === 'string' && req.query.access_token) {
  return verifyToken(req.query.access_token);
}
```
This is the canonical way to authenticate `EventSource` (which cannot set headers), so it is an accepted trade-off, but it places live 24h JWTs in URLs — reachable by proxies, access logs, and `Referer`.

### Proposed remedy (defence in depth)
- Prefer a short-lived, one-time SSE token minted from the JWT (e.g. 60s TTL) for the `access_token` query param, so leaked-URL tokens expire fast.
- Ensure access logs of the reverse proxy redact `access_token` / `db_token` query parameters.
- Document that JWTs in URLs are explicitly SSE-only.

---

## Finding S5 — CORS reflects any origin with credentials (debug gate shipped)

**Severity:** MEDIUM — ✅ **Fixed (2026-07-29)**

### Fix applied
`server/index.js` CORS origin callback now rejects unknown origins (`callback(null, false)`) instead of the debug gate that allowed them through (`callback(null, true)`). The `console.warn` for blocked origins is retained. Known/allowed origins and `.railway.app` subdomains continue to pass.
**Location:** `server/index.js` CORS middleware (lines 427–447).

### Root cause
The CORS origin callback allows every origin, including rejected ones, with an explicit debugging comment:

```js
if (allowedOrigins.includes(origin)) {
  callback(null, true);
} else {
  console.warn('CORS blocked origin:', origin);
  callback(null, true); // Allow anyway for debugging - change to false in production
}
```
Combined with `credentials: true`, the server emits `Access-Control-Allow-Origin: <attacker>` and `Access-Control-Allow-Credentials: true` for **any** origin.

### Mitigating factor
Authentication is Bearer-header (`Authorization`) and there is **no cookie-based session** (grep found no `res.cookie`/`req.cookies`/`cookie-parser`). Bearer tokens are not auto-attached cross-origin the way cookies are, so the classical "CSRF + reflected-CORS" credential theft is largely neutered. The residual risk: if any session state ever moves to cookies, or if a same-site fetch relies on `credentials: 'include'` to attach other headers, the open CORS becomes exploitable immediately.

### Proposed remedy
Ship the production policy:

```js
if (allowedOrigins.includes(origin)) {
  callback(null, true);
} else {
  callback(null, false);   // or: new Error('Not allowed by CORS')
}
```
Keep the railway subdomain allowance only for known preview environments; gate it behind a non-production flag if needed.

---

## Finding S6 — TLS certificate verification disabled on admin-configured DB and SMTP connections

**Severity:** LOW — ✅ **Fixed (2026-08-03)**
**Location:** `server/utils/email.ts` (`smtpRejectUnauthorized()`), `server/routes/admin.ts` (`buildTenantSslOption()`).

### Fix applied
Both SMTP and admin-configured tenant DB TLS verification are now controlled by environment variables rather than hardcoded `rejectUnauthorized: false`:

- `SMTP_ALLOW_INSECURE_TLS=0` (or `false`/`no`/`off`) enforces strict SMTP TLS verification (`rejectUnauthorized: true`). Any other value keeps the legacy permissive behaviour for shared-hosting compatibility.
- `DB_ALLOW_INSECURE_TLS=0` (or `false`/`no`/`off`) enforces strict verification for admin-configured tenant DB SSL connections.

A console warning is emitted whenever verification is disabled, prompting operators with valid certificates to opt in to strict verification. The default remains permissive so existing shared-hosting deployments with self-signed certs are not broken; the fix removes the unconditional hardcoded disable and provides a strict-verification opt-in.

### Root cause (historical)
SMTP (Brevo fallback / direct SMTP) and admin-configured external MySQL connections disabled TLS verification, explicitly to tolerate self-signed certificates on shared hosting. This made those connections blind to man-in-the-middle / certificate-spoofing attacks on the path between the CuraFlow server and the external DB or mail host.

### Proposed remedy (implemented)
- Provide explicit opt-in flags (`SMTP_ALLOW_INSECURE_TLS=0`, `DB_ALLOW_INSECURE_TLS=0`) to enforce strict verification (`rejectUnauthorized: true`).
- Log a warning when verification is disabled.
- Where self-signed certs are genuinely required, leave the default permissive path available rather than breaking existing deployments.

---

## Finding S7 — Permission gates trust JWT `role` instead of DB state (compounds the permission-model review)

**Severity:** high — ✅ **Fixed (2026-07-29)** (see [`SECURITY_REVIEW_ADMIN_PERMISSIONS.md`](./SECURITY_REVIEW_ADMIN_PERMISSIONS.md) Finding 4) — restated here because it is a *system-wide* pattern.

**Location:** `server/routes/dbProxy.js` (lines ~788–801) and `server/routes/atomic.js` (guards around lines 258–275, 311–327) write-gate `ShiftEntry`/`WishRequest`/`AbsenceRequest`.

### Fix applied
All three inline write guards (dbProxy, and the two `atomic.js` `ShiftEntry` guards) now delegate to a new `checkAdminPermission(masterDb, userId, key)` helper in `server/utils/permissions.js`, which re-reads `email`, `role`, `is_active`, and `permissions` from the DB row — **not** the JWT — and checks `is_active` in code (dropping the `is_active = 1` *filter* that previously made a deactivated user return no row and fall through to the lockout-safe `ALL_PERMISSIONS_TRUE`). A deactivated/demoted admin is now denied (`reason: 'inactive'` / `'not_admin'`) on their next protected write. The helper is fail-closed (DB error ⇒ deny). `TOKEN_EXPIRY` was deliberately **not** changed (business-rule constraint).

### Root cause (system view)
Every permission guard computes `role`/`is_active`/`is_super_admin` from `req.user` (the JWT, see `SECURITY_REVIEW_ADMIN_PERMISSIONS.md` "Critical invariant"), and loads only `permissions` from the DB. A deactivated or demoted admin (`is_active=0` or `role`≠`'admin'` in the DB) is still treated as an active admin until the 24h JWT expires. `hasPermission` is lockout-safe (null permissions ⇒ all-true), so `SELECT ... WHERE is_active=1` returning no rows yields **full** write access rather than denial.

This is the same root class as S2: the server trusts the client-issued token's claims where it should re-read authoritative DB state.

### Proposed remedy
See the permission-model review for the per-handler fix. System-wide guidance: ensure every enforcement site that already does a DB lookup for `permissions` re-reads `role` and `is_active` in the same query and denies on mismatch, instead of trusting the JWT's `role`.

---

## Finding S8 — `/api/master/tisoware/query` is an authenticated arbitrary-read against an external HR system

**Severity:** LOW (by design; recorded as accepted risk)
**Location:** `server/routes/tisoware.ts` `POST /query`, gated by `authMiddleware` + `requireSuperAdmin()` (super-admins only since 2026-09-04; previously `requirePermission('can_manage_system')`); execution via `server/utils/tisowarePhpProxy.js`.

### Root cause
The Tisoware DB Explorer passes a user-supplied SQL string to the PHP/ODBC proxy, scoped only by a `SELECT`/`WITH`-prefix check in `queryTisoware` (`server/utils/tisowareDataSource.js:60–62`) and `queryViaPhp`. That prefix check is **not** a security boundary — it does not prevent `UNION`, subqueries, `INTO`-less data exfiltration, or access to any table the TISO SQL login can read.

The subprocess path itself is safe: the SQL is written to the PHP process's **stdin** (`tisowarePhpProxy.js:149-150`), the script path is fixed (`tisowarePhpProxy.js:21`), `execPromise` uses static command strings (lines 166, 174, 183, 195) with no user interpolation. So this is **not** command injection — it is an intentional, permission-gated arbitrary-read surface.

### Concern
A `can_manage_system` admin gains full read of the external Tisoware time-tracking/personnel database. Treat `can_manage_system` as a high-trust capability equivalent to "read everything in Tisoware," and document that. If Tisoware holds highly sensitive data, consider restricting the allowed query shape (allowlist of tables/views) rather than free text.

> **Hardened (2026-09-04):** the whole `/api/master/tisoware` router is now gated by `requireSuperAdmin()` (the `SUPER_ADMINS_EMAILS` allowlist), not `can_manage_system`. The arbitrary-read surface is reachable only by the small set of named super-admins. The view-allowlist hardening below remains optional.

### Proposed remedy (hardening, optional)
- Constrain the explorer to a allowlist of vetted views in Tisoware rather than raw table access.
- Apply a `maxRows` cap inside `queryViaPhp` (currently `queryTisoware` declares `maxRows=1000` but never applies it — `tisowareDataSource.js:59` ignores its own argument).
- Audit-log every `/query` invocation with actor + query text.

---

## Finding S9 — `runQuery` `maxRows` parameter silently ignored (Tisoware)

**Severity:** LOW — ✅ **Fixed (2026-08-03)**
**Location:** `server/utils/tisowareDataSource.ts` `queryTisoware(query)` and `runQuery(query)`; `server/php-proxy/tisowareQuery.php` and `server/php-proxy/tisowareHttpProxy.php`.

### Fix applied
The misleading `maxRows` argument has been removed from `queryTisoware`/`runQuery`. The row cap is now enforced in both PHP proxies (`tisowareQuery.php` and `tisowareHttpProxy.php`), which stop fetching after 5000 rows while streaming results from ODBC. `POST /api/master/tisoware/query` therefore can no longer pull unbounded result sets. The paginated sample endpoint (`/tables/:schema/:table/sample`) already applies its own `LIMIT` clamp.

### Root cause (historical)
`maxRows` was accepted but never forwarded to `queryViaPhp` or applied; the PHP script received the raw query. An admin `/query` against a large Tisoware table could pull unbounded rows, which was a resource-exhaustion / data-volume concern rather than a break-in.

### Proposed remedy (implemented)
Drop the misleading parameter and enforce the cap at the PHP proxy boundary, where the result set is materialized. This keeps the Node-side API clean while bounding the worst-case result size.

---

## Finding S10 — SQL injection via unvalidated `dbName` in `CREATE DATABASE` / `USE`

**Severity:** HIGH — ✅ **Fixed (2026-07-29)**
**Location:** `server/routes/admin.js`, `POST /db-tokens/create-database` (`CREATE DATABASE IF NOT EXISTS \`${dbName}\``) **and** `POST /db-tokens/check-database` (`USE \`${dbName}\``). Both interpolate the request-supplied database name into a backtick-quoted identifier.

### Fix applied
Both routes now validate `dbName` with the existing `isValidIdentifier()` guard (already imported in `admin.js`) immediately after the non-empty check, returning a `400 'Ungültiger Datenbank-Name'` for any name containing backticks/quotes/semicolons/spaces. Behaviour for all legitimate database names is unchanged; only injection-shaped input is rejected. This is the same guard already used elsewhere in the file (e.g. the `repair` duplicate-delete path).

### Root cause
The handler derives a database name from the request body and interpolates it verbatim into a backtick-quoted SQL identifier:

```js
const dbName = (database || credentials.database || '').trim();   // user-controlled
if (!dbName) { return res.status(400).json({ error: '...' }); }
...
await adminPool.execute(
  `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
);
```

`dbName` is only checked for non-emptiness (a `.trim()`). It is **never** validated against an identifier regex, so a backtick (or quote) in `dbName` breaks out of the identifier context. mysql2 prepared statements parameterize **values**, not identifiers — and here `dbName` is interpolated as an identifier on a DDL statement against the admin-targeted server (which may itself be the master or a shared host). This is the same class of bug as S1.

### Mitigating factors
- The endpoint is gated by `authMiddleware` + an admin permission check, so exploitation requires an authenticated admin, not anonymity.
- `multipleStatements` is not enabled on the `adminPool`, so classic `; DROP` multi-statement payloads are blocked by the driver — but the breakout still allows arbitrary DDL within the single statement (e.g. naming/overwriting identifiers, or piggybacking via the collation/charset tail).

### Failure scenario
1. Authenticated admin sends `POST /api/.../create-database` with `database: "evil\` /* */` (or a payload that closes the backtick context and injects extra DDL).
2. The interpolated `CREATE DATABASE IF NOT EXISTS \`evil\`...\`` runs attacker-influenced SQL against the target MySQL server's admin connection.
3. Result: arbitrary DDL on a privileged connection reachable by any admin.

### Proposed remedy
Validate `dbName` with the shared identifier guard before interpolation:

```js
import { assertValidIdentifier } from '../utils/schema.js';
// ...
assertValidIdentifier(dbName, 'Datenbankname');   // throws 400 on backtick/quote/semicolon/space
await adminPool.execute(
  `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
);
```

---

## Finding S11 — Hardcoded default credentials in seed/admin route

**Severity:** HIGH — **OPEN** (not fixed: every remediation option changes operator workflow and/or requires rotating live accounts; deferred pending an explicit business decision)

### Scope (expanded after closer review)
The fixed password `CuraFlow2026!` appears in **two** files, not one:

1. **`server/routes/admin.js`** (`POST /migrate-users`, lines ~530–596) — a **live route** mounted behind `authMiddleware` + `requirePermission('can_manage_system')`, so it is reachable in any deployed environment. Holds `defaultPassword = 'CuraFlow2026!'`, bcrypt-hashes it (`bcrypt.hash(defaultPassword, 10)`), and inserts **19 accounts** (3 admins, 16 users), returning `defaultPassword` in the JSON response.
2. **`server/migrateUsers.js`** (lines ~20–296) — a standalone one-off script (`node migrateUsers.js`) that carries the same 19-account list with `password: 'CuraFlow2026!'` per row **and prints the password to stdout** at line 295 (`console.log('... Default password for all users: CuraFlow2026!')`).

The seeded accounts include 3 real admin emails (`andreasknopke@gmail.com`, `radiologie@kliniksued-rostock.de`, `teresa.loebsin@kliniksued-rostock.de`).

### Root cause
A fixed plaintext password and its bcrypt hash are embedded directly in source, violating the project rule: *"Never hardcode passwords (including demo/test/seed passwords) in source files, scripts, fixtures, Docker/compose files, tests, or docs."* Anyone with source access authenticates as an admin on any environment where these accounts exist.

### Why not fixed yet
There is no behaviour-preserving code fix. Every option is a business-rule change:
- Moving the literal to an env var (`SEED_DEFAULT_PASSWORD`, fail if unset) **breaks the migration tooling** operators use today unless the env var is set everywhere.
- The secret is already in **git history**, so removing it from the working tree does not rotate anything — the 19 accounts still authenticate with `CuraFlow2026!` until they are individually rotated.
- Removing the `/migrate-users` route changes functionality (it is a legacy Base44 one-time migration that may or may not still be needed).

### Required remediation (owner: product/ops decision)
- Decide whether `/migrate-users` and `migrateUsers.js` are still needed; if not, remove them.
- If still needed: source the password from a required env var; derive the bcrypt hash at runtime.
- **Rotate / force-password-reset** all 19 accounts (3 admins first) and purge the secret from git history (or accept that history retains it).
- Audit production for any account still authenticating with `CuraFlow2026!`.

---

## Finding S12 — Internal error message leaked to client

**Severity:** MEDIUM — ✅ **Fixed (2026-07-29)**
**Location:** `server/routes/admin.js` — four sites: `case 'check'` error branch, and the `POST /db-tokens/test`, `/check-database`, `/create-database` connection-error branches. Each previously concatenated raw `err.message`/`connErr.message` into the client-facing JSON error body.

### Root cause
Raw `err.message` (which may contain SQL errors, file paths, or internal detail depending on the failing operation) is concatenated into the client-facing JSON error body. This violates the rule: *"Never expose internal system details (stack traces, SQL errors, file paths) in API responses outside of development mode."*

```js
return res.status(500).json({ error: 'Fehler bei Integritätsprüfung: ' + err.message });
```

### Fix applied (2026-07-29)
All four raw-error bubbles that returned `err.message`/`connErr.message` directly to the client are now generic, with the technical detail retained in a `console.error` server log instead:

- `case 'check'` → `'Fehler bei Integritätsprüfung'`
- `POST /db-tokens/test` → `'Verbindung fehlgeschlagen'`
- `POST /db-tokens/check-database` → `'Verbindung fehlgeschlagen'`
- `POST /db-tokens/create-database` → `'Fehler beim Anlegen der Datenbank'`

User-visible change is limited to the error toast text; success-path behaviour is unchanged.

### Residual (intentional, left as-is)
`/timeslot-migration-status` (lines ~807–976) pushes `error: err.message` into a **diagnostic migration-status array** shown only to `can_manage_system` admins troubleshooting schema state. This is intentional admin diagnostic output, not a raw error bubble. Changing it would alter the admin migration-status UI (a business-rule change), so it was left untouched. Flag it for review if that route is ever exposed to lower-privileged roles.

---

## Finding S13 — Generic DB proxy reaches the master (account/auth) database → privilege escalation

**Severity:** CRITICAL — ✅ **Fixed (2026-09-04)**
**Location:** `server/routes/dbProxy.ts` (`POST /api/db`), `server/routes/atomic.ts` (`POST /api/atomic`), `server/index.ts` (`tenantDbMiddleware`).

### Reported by
IT security team — demonstrated live: a normal tenant user, from the browser developer console, reached the master database, minted a new token, and promoted their own account to admin.

### Root cause
The generic CRUD endpoints `/api/db` and `/api/atomic` operate on whatever pool `tenantDbMiddleware` resolved onto the request. When **no** `x-db-token` is present, that pool is the **master** database — the one holding the account/auth tables `app_users` and `db_tokens`. The handler validated `tableName` only as a SQL identifier (`assertValidIdentifier`, closing S1's injection hole) but **never restricted which tables** were reachable, and the write guards (`PROTECTED_WRITE_TABLES`) cover only `ShiftEntry`/`WishRequest`/`AbsenceRequest`. Authentication required only a valid JWT of **any** role.

End-to-end exploit (any authenticated tenant user, no admin, no second token):
1. `POST /api/db` with **no** `X-DB-Token` → `req.db` = master pool.
2. Body `{ "action":"update", "entity":"app_users", "id":"<own id>", "data":{ "role":"admin", "permissions":{...} } }`.
3. The generic UPDATE dispatch writes `app_users` on the master DB → **admin escalation**.
   Analogously `{ "action":"list", "entity":"db_tokens" }` exfiltrates every tenant's DB credentials.

This is the same trust-boundary class as S1/S2/S7: the server trusted a client-supplied table name and the absence of a token where it must constrain the reachable data plane.

### Fix applied
Introduced `server/utils/dbAccessGuard.ts` (`dbProxyDenialReason`, `isAccountLevelTable`) and enforced it at the top of both generic handlers, before any SQL runs:

- **Master-pool block:** a generic DB-proxy request that did **not** resolve to a tenant pool (`isCustomDb` false — i.e. no valid `x-db-token`) is rejected with **403**. CuraFlow runs strictly multi-tenant, so every legitimate generic DB-proxy request carries a tenant token; the master DB holds only account/auth data and is never a legitimate target of these endpoints (cross-tenant/central tables have dedicated routes).
- **Account-table hard-block (defence in depth):** `app_users` and `db_tokens` are rejected **by name** (case-insensitive) regardless of the resolved pool, so a future code path that accidentally resolves the master pool still cannot touch them.

The **master frontend** (`src/master/`) is unaffected: it never calls `/api/db` or `/api/atomic` — it uses only dedicated, permission-gated endpoints (`/api/master/*` behind `can_manage_master_data`, `/api/admin/*` behind `can_manage_system`), which run fixed parameterized SQL and are not generic table dispatchers.

### Tests
`server/__tests__/dbAccessGuard.test.js` — 8 unit tests covering the master-pool denial, the account-table hard-block (including on a tenant pool), case-insensitive matching, and the allowed tenant-table path.

### Residual / related (super-admin-only, by design)
Two master endpoints remain powerful and are now gated to **super-admins only** via `requireSuperAdmin()` (the `SUPER_ADMINS_EMAILS` allowlist), tightened from `can_manage_system` on 2026-09-04: `POST /api/master/tisoware/query` (arbitrary **read** of the external Tisoware HR DB — accepted risk S8) and `/api/master/database` (full master DB dump). Neither a normal user nor a non-super `can_manage_system` admin can reach them. Optional further hardening (restrict the Tisoware explorer to a vetted view allowlist; gate the dump behind an out-of-band approval) is tracked separately from this fix.

---

## Lower-severity / accepted-risk observations

- **`express.json` limit 10 MB globally** (`server/index.js:467`) is large for a scheduling API and raises the DoS floor for authenticated endpoints; consider a smaller global limit with per-route overrides for upload routes (the certificate route already uses its own 5 MB multer limit).
- **`app.set('trust proxy', 1)`** is appropriate for a single reverse proxy (Railway/Coolify) but should be revisited if additional proxy hops are introduced, to avoid IP-spoofing in rate-limit/audit logic.
- **Static SPA fallback** via `sendFile(path.join(distPath, htmlFile))` (`server/index.js:590`) and `express.static(distPath)` — both safe against `..` traversal (`express.static` sanitizes; the `htmlFile` is a ternary of two literals), so no path traversal here.
- **`pptugv` / phpMyAdmin fallback** in `master.js` programmatically logs into phpMyAdmin with stored credentials and scrapes an export. Not user-controllable (env-driven base URL/credentials), so not SSRF, but it surfaces credentials into a cookie and adds a fragile scraping path; prefer direct SQL access over the PMA fallback where possible.
- **Password diagnostics in `tisowareDataSource.js` `getConnectionStatus`** returns password shape information (length, quote-wrapping, `#` presence) in the response body to any `can_manage_system` admin. Low-impact (admin-only, true password never returned), but it leaks credential shape — consider server-log-only.

---

## Cross-cutting theme: trust boundaries

Three of the HIGH findings (S1, S2, S7) share one root cause pattern: **the server trusts client-supplied or token-supplied claims where it should consult authoritative, server-resolved state.**

- S1 trusts the request body's `entity` as a SQL identifier instead of validating it.
- S2 trusts the `X-DB-Token` header as the user's tenant instead of re-checking `allowed_tenants`.
- S7 trusts the JWT's `role` field instead of the DB's `role`/`is_active`.

A single remediation posture covers all three: at every enforcement boundary, resolve the *authoritative* value from the database (valid identifier set, allowed-tenant list, current user row) and reject when the client-supplied value does not match. Combined with the permission-model fixes in [`SECURITY_REVIEW_ADMIN_PERMISSIONS.md`](./SECURITY_REVIEW_ADMIN_PERMISSIONS.md), this closes the end-to-end escalation/bypass paths.

---

## Verification performed

- `authMiddleware` (`server/routes/auth.js:187–203`) sets `req.user` to the decoded JWT; login token (`server/routes/auth.js:315–320`) carries only `sub/email/role/doctor_id` with `expiresIn: '24h'`.
- No `multipleStatements` option on any mysql2 pool (`server/index.js:252,309`; `server/utils/mysqlConfig.js`).
- No cookie-based auth: `res.cookie`/`req.cookies`/`cookie-parser` absent across `server/`.
- `tenantDbMiddleware` (`server/index.js:342–398`) does not consult `allowed_tenants` before routing `req.db`.
- `tableName` interpolated into SQL with no identifier validation (`server/routes/dbProxy.js`); column names are filtered against `SHOW COLUMNS` results.
- `tisowarePhpProxy.js` spawns a fixed script path and passes SQL via stdin (no shell); `execPromise` uses static commands only.
- `db_token` placed in an email link (`server/routes/certificates.js:278`); JWT placed in a URL for SSE (`server/routes/auth.js:43`).
- Certificates upload/download: parameterized SQL, tenant-key scoping, MIME allowlist, `Content-Disposition` sanitization (`server/routes/certificates.js`).
- `getTisowareTableColumns`/`getTisowareTableSample` sanitize schema/table via whitelist regex (`server/utils/tisowareDataSource.js:95–97,120–122`) — contrast with dbProxy, which does not.

## Status legend — ✅ Fixed items (verified 2026-08-03)

These defensive measures are present and active in the codebase (not numbered findings, but verified baseline controls):

- ✅ **Rate limiting** — `server/index.ts`: general API limiter (800/min), stricter `authLimiter` (30/15min, `skipSuccessfulRequests`), plus an `internalAuthLimiter` for high-frequency `/me`/`/presence` routes. The `/jitsi-token` and `/cowork` exemptions remain in place but are moot: CoWork is retired and those endpoints answer `410 Gone` (`server/utils/coworkDeprecated.ts`).
- ✅ **Password hashing** — `server/routes/auth.js`: `bcryptjs` with cost factor 12 on both registration and password-change paths.
- ✅ **Response sanitization** — `sanitizeUser` in `auth.js:217` strips `password_hash`/sensitive fields before returning user objects to the client.
- ✅ **Admin API protection** — `adminMiddleware` + `requirePermission(key)` enforce per-request permission checks against DB-loaded `app_users.permissions` (see the separate permission-model review for enforcement-site caveats).
- ✅ **Bulk operations auth** — tenant scoping via `allowed_tenants`; bulk write handlers operate on `req.db` resolved per-tenant.
- ✅ **Error handling / centralized error handler** — `server/index.js:610–648`: a single structured error handler returns generic messages to clients and logs structured context server-side.
- ✅ **File upload hardening** — `server/routes/certificates.js:35–53`: multer with a MIME allowlist, size limit, and filename sanitization on the certificate upload path.
- ✅ **CORS origin policy (Finding S5)** — `server/index.js` now rejects unknown origins (`callback(null, false)`).
- ✅ **Sort-field identifier validation (related to S1 class)** — `server/routes/dbProxy.js` now calls `assertValidIdentifier()` on the sort field before `ORDER BY` interpolation.
- ✅ **S1 closed (Phase 1 PRs 1.0–1.5)** — Kysely adapter `server/utils/db.js` (`createKysely` + `mysql2/promise` callback bridge) routes all dynamic-identifier SQL through central escaping. Every site in `dbProxy.js` (create/update/delete/list/filter/get/bulkCreate/loadStatusForId) and `atomic.js` (all 5 helpers) is migrated. **Both filter-key injection holes closed** via `sql.ref`; **bulkCreate** migrated via `kysely.transaction().execute` (atomicity verified by a new e2e rollback test). Per-PR grep gate shows zero residual hand-built identifier interpolation. `assertValidIdentifier` remains as defence-in-depth.
- ✅ **Encryption key no longer logged** — `server/utils/crypto.js` no longer prints the `JWT_SECRET` SHA-256 hash prefix.
- ✅ **`dbName` identifier validation (Finding S10)** — `admin.js` `create-database` and `check-database` routes now reject non-identifier database names before `CREATE DATABASE`/`USE` interpolation.
- ✅ **Generic client error messages (Finding S12)** — `admin.js` no longer returns raw `err.message`/`connErr.message` to the client on the four error paths (`check`, `db-tokens/test`, `check-database`, `create-database`); technical detail is server-log-only.
- ✅ **Per-user tenant authorization (Finding S2)** — `tenantDbMiddleware` now resolves the presented `X-DB-Token` to a tenant id and rejects (403) when it is not in the user's `allowed_tenants`; master pool bypassed, fail-open on lookup error.
- ✅ **DB-backed permission gates (Finding S7)** — dbProxy + both atomic write guards re-read `role`/`is_active`/`permissions` from the DB row via `checkAdminPermission`; deactivated/demoted admins are denied immediately instead of for up to `TOKEN_EXPIRY`.
- ✅ **`isServicePosition` fail-closed (ADMIN F6)** — dbProxy + atomic `isServicePosition` now treat a DB lookup error as "protected", so a transient error can no longer bypass the `can_edit_schedule` check.
- ✅ **Tisoware row cap (Finding S9)** — the misleading `maxRows` parameter was removed from `queryTisoware`/`runQuery`; both PHP proxies cap results at 5000 rows while streaming from ODBC, so `/api/master/tisoware/query` cannot return unbounded result sets.
- ✅ **ShiftEntry partial-position guard (ADMIN F5)** — `server/routes/dbProxy.ts` now resolves the existing record's `position` for update/delete payloads that omit it, closing the bypass where omitting `position` skipped the `can_edit_schedule` check. Covered by `server/__tests__/dbProxy.shiftGuard.test.js`.
- ✅ **Reminder links without DB credentials (Finding S3)** — certificate reminder emails now embed a short-lived HMAC-signed `rt` token instead of the raw tenant `db_token`; `/api/certificates/reminders/resolve` verifies the token, ownership, and returns only tenant/qualification hints. Frontend support in `src/pages/CertificateUpload.tsx` and `src/api/client.ts`.
- ✅ **TLS verification opt-in (Finding S6)** — SMTP and admin-configured tenant DB connections expose `SMTP_ALLOW_INSECURE_TLS=0` / `DB_ALLOW_INSECURE_TLS=0` to enforce `rejectUnauthorized: true`; default remains permissive for shared-hosting compatibility, with a warning logged when verification is disabled.

> Note: Items above marked ✅ are *present and verified* controls / fixed findings. **S1 is now closed** (Phase 1 query-builder migration complete). The remaining open numbered findings are **S4, S8, and S11**. S4 is an accepted trade-off (SSE `EventSource` cannot set headers). S8 is an accepted, permission-gated arbitrary-read surface for `can_manage_system` admins. S11 (hardcoded `CuraFlow2026!`) is **deferred pending a business decision** — see its section.

## Scope and limits

- Static review only; no runtime exploitation, no fuzzing, no dependency-CVE database scan (versions were spot-checked against known-bad ranges but not formally audited).
- Frontend (`src/`) reviewed only where it shapes request payloads (e.g. reorder `{order}` bypass, dialog granting) — see the permission-model review.
- Secrets management, infrastructure, and deployment hardening (Coolify/Traefik/Railway) are out of scope except where they touch app code.
- Originally a report-only document; the ✅ Fixed entries above reflect fixes applied on 2026-07-29.
