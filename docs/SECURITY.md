# Security Model & Production Architecture

## Authentication, Sessions & Recovery
- **Password hashing:** Node `crypto.scryptSync` with 16-byte random per-user salt (`scrypt$<salt>$<hash>`) verified via `crypto.timingSafeEqual` (`server/auth.ts`).
- **Sessions:** 32-byte random tokens stored as SHA-256 hashes in **Neon PostgreSQL** (`sessions` table; SQLite in local dev), delivered via `HttpOnly`, `SameSite=Lax`, `Secure` cookies (auto-enforced on Vercel and when `COOKIE_SECURE=true`), with 7-day TTL, active-account verification, and session revocation.
- **Persistent rate limiting:** Auth endpoints (`login`, `register`, `forgot-password`, `accept-invite`, `demo-login`, `change-password`) enforce **database-backed sliding-window rate limits** (`rate_limits` table shared across all serverless instances) keyed by Express's trust-proxy-verified `req.ip`.
- **Self-serve password recovery:** `POST /api/v1/auth/forgot-password` generates a single-use 72-hour reset token for non-disabled accounts without enumerating whether an email exists.
- **Suspended-account safety:** Disabling a user immediately revokes all active sessions AND deletes pending invite/reset tokens; `acceptInvite` rejects disabled accounts.

---

## Multi-Tenant Isolation & Role-Based Access Control (RBAC)

Enforced **server-side** before any data is mutated or serialized (`server/auth.ts`, `server/app.ts`, `src/constants/rbac.ts`). Every query and mutation is scoped by `orgId`; regular Workspace Admins cannot access other organizations or modify Platform Super Admin (`isSuperAdmin: true`) accounts.

| Capability | Platform Super Admin | Workspace Admin (`admin`) | Project Manager (`pm`) | Developer (`dev`) | Client Viewer (`viewer`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Cross-tenant telemetry, moderation & signup toggle | Yes | No (`403`) | No (`403`) | No (`403`) | No (`403`) |
| Manage team members, roles & invite links (own org) | Yes | Yes (non-super only) | No | No | No |
| Create / delete projects | Yes | Yes | Create only | No | No |
| Edit tasks, import CSV, custom fields, draft reqs | Yes | Yes | Yes | Yes | No (read + comment) |
| Approve requirements / docs / deliverables | Yes | Yes | Yes | No | No |
| View & manage Budget / EVM / expenses / hourly rates | Yes | Yes | Yes | **Masked (`0` / `[]` / `null`)** | **Masked (`0` / `[]` / `null`)** |
| View Repository / manage & merge PRs | Yes | Yes | Yes | Yes (no webhook secret config) | Stripped |
| Manage Automations | Yes | Yes | Yes | No | Stripped |
| View user directory | All orgs | Own org | Project collaborators | Project collaborators | Collaborators only; PII & foreign `projectIds` masked |

### Separation of Duties & Isolation
- **Expense approvals:** The submitter cannot self-approve an expense when another active Admin/PM with access to that project exists (`403`).
- **Last-admin guard:** Demoting or disabling the last active Workspace Admin in an organization is rejected (`400`).
- **Project-scoped notifications:** Reminders, `@mentions`, expense approvals, meeting invites, and automation alerts are filtered strictly to active users inside the same organization with access to that project.

---

## File Upload & Private Cloud Storage (`server/storage.ts`)
- **Private object storage:** Production uploads persist to **Vercel Private Blob** (`access: 'private'`) and stream exclusively through authenticated `/api/v1/files/:fileId` after `orgId` and project-access checks.
- **Magic-byte & extension validation:** Every upload is validated by its file signature AND an explicit active-extension blocklist (`.html`, `.svg`, `.xml`, `.js`, `.php`, `.exe`, `.sh`, etc.) plus a 4 KB `<script>`/`<iframe>` text scan.
- **Safe download headers:** Always emits `X-Content-Type-Options: nosniff` and RFC 5987 sanitized `Content-Disposition` (CRLF stripped; unsafe MIME types forced to `attachment`).

---

## Web, CSRF, Cron & Webhook Hardening
- **Strict Helmet CSP:** `script-src 'self'` (zero `'unsafe-inline'` scripts — theme pre-paint runs from `/theme-init.js`), `object-src 'none'`, `frame-ancestors 'self'`.
- **CSRF & CSWSH protection:** All mutating `/api/v1/*` routes (except HMAC-signed Git webhooks) verify `Sec-Fetch-Site !== 'cross-site'` and matching `Origin`/`Host`; WebSocket `/ws` upgrades enforce matching `Origin`/`Host`.
- **Signed Git webhooks:** `POST /api/v1/webhooks/git/:projectId` requires a per-project webhook secret and validates GitHub `X-Hub-Signature-256` or GitLab `X-Gitlab-Token` via `crypto.timingSafeEqual`.
- **SSRF-safe outbound webhooks:** Automation webhook dispatches require public `https://` hosts and block `localhost`, private IPv4/IPv6 ranges, and `.local`/`.internal` destinations.
- **Scheduled Cron security:** `GET /api/v1/cron/reminders` requires `Authorization: Bearer <CRON_SECRET>` verified via `crypto.timingSafeEqual`.
- **XSS & CSV safety:** Wiki and comments render via pure React parsers (zero `dangerouslySetInnerHTML`, `^https?://` URL allowlists on links/meetings/clone URLs); CSV exports neutralize formula prefixes.

---

## Production Environment Variables
- `DATABASE_URL` / `DATABASE_URL_POOLED` — Neon Serverless PostgreSQL connection string (`sslmode=verify-full` normalized automatically)
- `BLOB_READ_WRITE_TOKEN` — Vercel Private Blob store token
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Initial Platform Super Admin account
- `CRON_SECRET` — Bearer token for Vercel Cron `/api/v1/cron/reminders`
- `RESEND_API_KEY` & `EMAIL_FROM` — Outbound email provider for invites, password recovery, and reminders
- `ALLOW_DEMO_LOGIN=false`, `COOKIE_SECURE=true`, `PRODUCTION_SEED_MODE=clean`
