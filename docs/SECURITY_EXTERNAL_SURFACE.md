# External attack surface — what could be compromised

> **Purpose.** CuraFlow trusts a set of systems it does not own. This register lists
> every one of them, ranked by what an attacker gains if it falls. It is meant to be
> re-read when a dependency is added, a provider is switched, or a breach wave hits
> the news.
>
> Verified against the code on 2026-11-19 (`docs/capability-catalog` branch).
> `npm audit` figures are from that date and will drift — re-run them, do not quote
> them.

## How to read the rankings

| Rank | Meaning |
|---|---|
| **A** | Compromise means attacker code runs with the user's session, or a credential is already public |
| **B** | Compromise leaks personal data (names, diagnoses, certificates) or lets the attacker act as the tenant |
| **C** | Compromise causes outage, wrong data, or a foothold that ranking A/B systems can escalate from |
| **D** | Build-time only — poison enters through the pipeline rather than at runtime |

---

## A — Code that executes inside the user's browser

These are the worst kind: the attacker does not need an account, and the browser
cannot tell their JavaScript from ours.

### A1 · Jitsi `external_api.js` — remote script, full DOM access

`src/components/CoWorkWidget.tsx:239` defaults to the **public** instance:

```
VITE_JITSI_BASE_URL || 'https://meet.jit.si'
```

`loadJitsiExternalApi()` (`CoWorkWidget.tsx:105`) injects
`${baseUrl}/external_api.js` as a `<script>` tag. That is third-party JavaScript
executing in the app origin, not a sandboxed iframe. It can read `localStorage`
(where the tenant DB token lives), call every API the user can call, and exfiltrate.

*If `meet.jit.si` or a self-hosted Jitsi instance is compromised, this is a full
account takeover path.*

Mitigations:

- Point `VITE_JITSI_BASE_URL` at an instance you operate, never `meet.jit.si`.
- Add `integrity`/`crossorigin` to the injected script (blocks silent swaps, but
  requires pinning a version that Jitsi does not do) or drop the integration.
- A CSP that allowlists the Jitsi origin limits blast radius to that origin.

### A2 · Logo image from a stranger's Supabase bucket

Two components hotlink the same file:

- `src/pages/AuthLogin.tsx:131`
- `src/Layout.tsx:280`

```
https://qtrypzzcjebvfcihiynt.supabase.co/storage/v1/object/public/base44-prod/…
```

Nobody in this repo controls that bucket. Consequences:

- The bucket owner can replace the image at will (defacement on the login screen is
  the least of it — the request also tells a third party the referrer and the client
  IP of every login, from a hospital network).
- If the bucket is deleted, the login page loses its logo.

Mitigation: copy the file into `public/` and serve it yourself. This is a one-line
change with no downside.

### A3 · The ticket system and its API key (see B1 too)

`src/lib/ticketService.ts:48` posts to `VITE_TICKET_SYSTEM_URL`. Because
`VITE_TICKET_API_KEY` is read with `import.meta.env`, **it is inlined into the
public bundle**. Vite's own docs are explicit that `VITE_*` values are not secret;
anyone who loads the app can read it.

Data leaving the browser: reporter name, reporter e-mail, free text, urgency.
Data arriving: the ticket system's response, rendered in the UI.

Mitigation: proxy ticket creation through the CuraFlow backend (`POST /api/support/tickets`)
so the key stays server-side, and validate/allowlist the ticket URL server-side.

### A4 · Missing CSP — the multiplier

`server/index.ts:586`:

```ts
helmet({ contentSecurityPolicy: false })  // "CSP handled by Coolify/Traefik reverse proxy"
```

`public/_headers` defines caching rules only. A repository-wide search for
`Content-Security-Policy` returns nothing.

So **nothing in this repository restricts which origins may serve script or connect**.
A1–A3 are only survivable if the reverse proxy enforces a policy — and that claim is
documented but unverified, and it does not travel with the image (Railway, local
`docker compose`, `start:master` all serve without it).

Mitigation: set CSP in Express with `helmet` (allow `'self'`, the Jitsi origin, the
ticket origin, `data:` for images), plus `Referrer-Policy: no-referrer`. If the edge
already sets it, emit it in Express anyway and let the edge override — belt and
braces for a hospital system.

---

## B — Secrets and data already exposed

### B1 · `VITE_TICKET_API_KEY` — a credential in public JavaScript

Covered above. Treat any value ever deployed as **already leaked** and rotate it on
the ticket system side; a rebuild with the key removed does not invalidate the copy
attackers may already have.

### B2 · Tenant DB tokens in `localStorage`

`src/components/dbTokenStorage.ts` stores the per-tenant database token in
`localStorage`. That is the tenant isolation boundary (finding S2 in
`SECURITY_REVIEW_SYSTEM.md`). Any XSS — including one delivered through A1 or A2 —
reads it and gains the tenant. It is not an external element, but it is what makes
every external element above matter.

### B3 · Certificate OCR text sent to an LLM

`server/utils/certificateAnalyzer.ts:613` builds a prompt from
`ocrResult.text` and posts it to `${LLM_VISION_BASE_URL}/chat/completions`.
Medical certificates carry the holder's name. So each upload transmits staff
personal data to whichever endpoint is configured.

Questions to answer operationally, not in code:

- Is `LLM_VISION_BASE_URL` a self-hosted model or a third-party API? If third-party:
  is there a data-processing agreement, and is EU processing contractually fixed?
- Does the provider train on submitted data? Is that a setting someone verified?
- A prompt-injection payload inside a certificate image can steer the checker. The
  result currently drives an upload decision (`approved`), so "instruction hidden in
  a scanned document" is a real attack on a business rule.

Mitigation: keep the model on your own infrastructure if at all possible; log which
provider answered; treat the OCR text as PHI and keep it out of logs.

---

## C — Outbound integrations the server talks to

### C1 · TisoWare (MSSQL) and the PHP proxy

- `server/utils/tisowareDataSource.ts` connects with `TISO_SERVER` / `TISO_USER` /
  `TISO_PASS` through `msodbcsql18` bundled in the image.
- `server/php-proxy/tisowareHttpProxy.php` is an alternative transport.

Risk: the credentials sit in the container environment; the driver is a
Microsoft-signed binary in a Debian image. A compromised ODBC driver or PHP runtime
reads every absence record — the same data the app itself protects.

### C2 · PPUGV / PPBV via HTTP, with a phpMyAdmin fallback

`server/routes/master.ts:3679`:

```ts
PPUGV_PMA_BASE || `http://${PPUGV_HOST}/phpmyadmin`
```

Default `PPUGV_HOST` is `10.10.199.14`. Plain **HTTP**, and a `phpMyAdmin` login form
is driven with credentials from the environment (`master.ts:3837`).

Risk: on-path attacker on the internal network sees the DB user and password in
cleartext; a compromised phpMyAdmin instance is a direct database foothold. The
credentials are also *the same class* as the payroll/staffing source of truth.

Mitigation: TLS on the MySQL port, drop the HTTP/phpMyAdmin fallback (or require it
to be explicit and https), and use a read-only account for the import.

### C3 · Brevo (transactional e-mail)

`server/utils/email.ts:99` posts to `https://api.brevo.com/v3/smtp/email` with
`BREVO_API_KEY`; SMTP via `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS` is the alternative.

Risk: the provider holds the mail body (schedule, absences, names) and the key. A
compromised key lets an attacker send correctly branded mail **as your domain** —
the highest-value phishing position for staff who already trust the system.

Mitigations: SPF/DKIM/DMARC with a strict policy; rotate the key on a schedule; keep
the API key out of any client bundle; prefer the server-side path only.

### C4 · openholidaysapi.org

`server/routes/holidays.ts:238` fetches school and public holidays. Unauthenticated,
no integrity check, no signature. A compromised or spoofed response changes which days
the planner treats as holidays — silently wrong staffing for weeks. Currently that is
the only protection: the response is not validated beyond parsing.

Mitigation: validate the shape, cache aggressively, and pin a fallback table so a
provider outage or a poisoned response cannot silently alter the plan.

### C5 · Tesseract language data downloaded at runtime

`server/utils/certificateAnalyzer.ts:66` creates a worker with default options. The
comment in that file states the models are fetched on first use (~10 MB per language),
i.e. from the package's default CDN — code and data the container downloaded *after*
it was built and scanned.

Risk: this is remote content execution at runtime, in the OCR path that decides
whether a certificate is accepted.

Mitigation: vendor the `traineddata` files into the image and set `langPath` to a local
path. Then builds are reproducible and offline.

### C6 · Web push endpoints

`server/utils/webPush.ts` + `pushSubscriptions.ts` store browser endpoints
(Google/Mozilla/Apple push services, plus whatever corporate MDM pushes). Payloads
carry schedule and absence notices.

Risk: the push services see content and metadata; a leaked VAPID private key lets
anyone send notifications to your users.

Mitigation: keep `VAPID_PRIVATE_KEY` in the secret store only, rotate if the
environment is ever dumped, and keep payloads free of patient-adjacent detail.

### C7 · The ticket system as a data sink

In addition to B1: free-text reports travel to another application, owned by the same
organisation but a separate attack surface. This repository holds the *producer*
contract (`docs/integration/ticketsystem-target-flow.md`); that system's own exposure
is out of scope here and is reviewed separately.

---

## D — Build and release pipeline

**No compromise needed at runtime — the poison enters the artefact.**

### D1 · npm dependency tree

| Package | Prod deps | Total packages in lockfile |
|---|---|---|
| Frontend (`package.json`) | 63 | **955** |
| Server (`server/package.json`) | 20 | **333** |

Per-root inventory — version, licence and component list — is in the CycloneDX
files under [`sbom/`](../sbom/README.md), regenerated by `npm run sbom:frontend`
and `npm run sbom:backend`.

Every one of those runs either in the build or in the container. Notable breadth:
`three`, `exceljs`, `jspdf`, `html2canvas`, `sharp`, `tesseract.js`, `canvas-confetti`,
`framer-motion`, `recharts` — each pulls a long transitive tail. `moment` is in
maintenance mode upstream.

### D2 · Current known vulnerabilities (`npm audit`, 2026-11-19)

**Server — 15 findings (1 critical, 10 high):**

| Package | Severity | Why it matters here |
|---|---|---|
| `proxy-addr` | **critical** | IP spoofing via IPv4-mapped IPv6 trust subnet. `req.ip` is what `isTrustedNetworkRequest()` (`server/utils/trustedNetwork.ts:119`) and every rate limiter read, so a spoofed address can satisfy the trusted-network **exemption from the second factor** for every account except super-admins (`maySkipSecondFactor`, `server/utils/twoFactor.ts:77`) and can slip past per-IP throttling. Exploitability depends on the proxy in front: `app.set('trust proxy', 1)` trusts one hop, so the attacker must be able to reach the app through that hop with a crafted `X-Forwarded-For`. |
| `mysql2` | high | Auth-plugin downgrade to `mysql_clear_password` leaks plaintext DB credentials |
| `sharp` (libvips/libheif/librsvg) | high | Image-parsing RCE class; runs on uploaded certificate images |
| `nodemailer` | high | SMTP command injection, plus `raw`/`jsonTransport` bypassing file/URL access guards (SSRF, local file read) |
| `path-to-regexp`, `qs`, `body-parser`, `compression`, `minimatch`, `brace-expansion`, `tmp`, `zod` | high/moderate | ReDoS and memory-exhaustion DoS |

**Frontend — 15 findings (6 high, 9 moderate):** `postcss`, `source-map-js`,
`brace-expansion`, `nanoid`, `tmp`, `zod` (memory exhaustion on oversized
collections — reaches form validation).

Two are worth reading in full rather than counting: `proxy-addr` undermines the
2FA/trusted-network logic, and `mysql2` leaks credentials to a malicious server.

`npm audit fix` resolves most non-breaking ones; `sharp` and `nodemailer` need a major
bump (both are reachable features, so the bump needs a test pass, not a blind push).

### D3 · Container and OS base

- `node:22-slim` (three stages) and `mysql:8.4` (compose) — **referenced by tag, not
  digest**. A re-push of the tag silently changes what gets built.
- `apt-get install`: `poppler-utils`, `curl`, `gnupg2`, `msodbcsql18`, `unixodbc-dev`,
  `php-cli`, `php-odbc`, `tdsodbc`, `freetds-common` — plus the **Microsoft package
  repository key** fetched at build time from `packages.microsoft.com`.
  Whoever controls that key controls one `apt-get install` in the image.

Mitigations: pin images by digest, pin the MS repo key by fingerprint, and scan the
built image (the project currently has no image scan step).

### D4 · GitHub Actions pinned by moving tags

`.github/workflows/`: `actions/checkout@v4`, `setup-node@v4`, `upload-artifact@v4`,
`docker/setup-buildx-action@v3`, `login-action@v3`, `build-push-action@v6`.

A tag is mutable — the tj-actions/changed-files incident is the standard example. Every
job also receives `GITHUB_TOKEN` and, for the Docker push, `GHCR` credentials.

Mitigation: pin each action to a commit SHA (with the tag in a comment), and treat
workflow changes as privileged code review.

### D5 · Release handoff to CaddyTower

`docker-demo.yml` computes `sha256=openssl dgst -sha256 -hmac "$CADDYTOWER_DEPLOY_WEBHOOK_SECRET"`
and posts it — an HMAC-signed deploy trigger, which is the right pattern. The remaining
risk is the secret itself and the fact that the webhook pulls the image: whoever can
push to GHCR can deploy.

Mitigation: restrict who can push the image tag, keep the webhook secret in repository
secrets only, and consider image digest pinning in the deploy step.

### D6 · No automated watch

There is no `.github/dependabot.yml`, no `npm audit` step in CI, no SAST and no
CodeQL. Vulnerabilities are found when a human runs `npm audit` — which is how the
list in D2 surfaced.

A bill of materials **does** exist: `npm run sbom:frontend`, `npm run sbom:backend`
and `npm run sbom:image` write the CycloneDX 1.6 files under
[`sbom/`](../sbom/README.md) — frontend, backend, container, MySQL and the
hand-maintained platform manifest. It is not generated automatically, so it is
only as current as the last manual run — `metadata.timestamp` in each file says
which lockfile state it describes.

That bill also found **14 frontend dependencies that nothing imports**
(`three`, `moment`, `lodash`, `framer-motion`, `html2canvas`, `canvas-confetti`,
`react-leaflet`, `react-markdown`, `react-hot-toast`, `exceljs`, `zod`,
`@hookform/resolvers`, `@radix-ui/react-toast`, and `mysql2` — a MySQL driver in the
browser bundle). Each is installed, shipped and patched by nobody. One of them,
`react-leaflet`, is the only Hippocratic-2.1 (non-OSI) licence in the tree.

Highest-value single change: enable Dependabot for `npm` (both package roots) and
`docker`, and add a CI job that fails on `critical`.

---

## The short version

Ranked by what one compromise buys the attacker:

1. **`proxy-addr` + `TRUSTED_NETWORKS`** — a spoofed client IP can satisfy the trusted-network
   exemption from the second factor (all accounts except super-admins) and defeat per-IP
   rate limiting. Fix first; it is a version bump. Then re-check how the proxy sets
   `X-Forwarded-For`.
2. **`VITE_TICKET_API_KEY`** — already public. Rotate, then move the call server-side.
3. **Missing CSP** — turns every other client-side item into a full takeover. Cheap to add.
4. **Jitsi remote script from a public instance** — arbitrary code in the app origin.
5. **Hotlinked Supabase logo** — trivial to fix, and today it leaks every login to a third party.
6. **`mysql2` auth downgrade** — plaintext DB credentials to a hostile server.
7. **PPUGV over plain HTTP with phpMyAdmin** — internal-network trust that the data does not deserve.
8. **`sharp` / `nodemailer` / `postcss`** — reachable parsing and SSRF/file-read paths on user input.
9. **Tesseract runtime download** — remote code and data in the OCR path.
10. **Unpinned actions, images and MS repo key** — build-time poison with the widest blast radius of all.

Not ranked, because they buy nothing until exploited: the **14 unused frontend
dependencies** are pure surface. Removing them shrinks the patch burden and the
bundle without changing a single feature.

## What this document does not cover

Application logic (authorization, tenant isolation, input validation) lives in
`docs/SECURITY_REVIEW_SYSTEM.md` and `docs/SECURITY_REVIEW_ADMIN_PERMISSIONS.md`.
The per-module inventory (version, licence, component list) is the CycloneDX set
in [`sbom/`](../sbom/README.md), generated by `npm run sbom:frontend`,
`npm run sbom:backend` and `npm run sbom:image`. This register stops at the
boundary: what the code trusts
that it does not own.
