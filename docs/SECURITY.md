# Security Model & Production Checklist

## Authentication & Sessions
- **Password hashing:** Node `crypto.scryptSync` with 16-byte random per-user salt (`scrypt$<salt>$<hash>`) verified with `crypto.timingSafeEqual` (`server/auth.ts`).
- **Sessions:** 32-byte random tokens stored as SHA-256 hashes in SQLite (`sessions` table), delivered via `HttpOnly`, `SameSite=Lax` cookies (`Secure` enabled when `NODE_ENV=production` and `COOKIE_SECURE=true`), with 7-day TTL and user-facing session revocation.
- **Rate limiting:** Auth endpoints (`login`, `register`, `accept-invite`, `demo-login`) enforce IP rate limits (`40 req / 60s`).
- **Safe production defaults:**
  - `ALLOW_DEMO_LOGIN` defaults to **`false`** when `NODE_ENV=production`.
  - `ALLOW_PUBLIC_REGISTRATION` defaults to **`false`** (invitation-only via single-use tokens).
  - If `SEED_DEFAULT_PASSWORD` is unset in production, a random per-boot secret is generated instead of falling back to a public demo password.

---

## Role-Based Access Control (RBAC)

Enforced **on the server** before data is mutated or serialized (`server/auth.ts`, `server/app.ts`, `src/constants/rbac.ts`):

| Capability | Admin | Project Manager (`pm`) | Developer (`dev`) | Client Viewer (`viewer`) |
| :--- | :---: | :---: | :---: | :---: |
| Manage users, roles & invites | Yes | No | No | No |
| Create / delete projects | Yes | Create only | No | No |
| Edit tasks, sprints, requirements | Yes | Yes | Tasks & draft reqs | No (read + comment) |
| Approve requirements / docs / deliverables | Yes | Yes | No | No |
| View & approve Budget / EVM / hourly rates | Yes | Yes | No | Masked (`0` / `[]` / `null`) |
| View Repository / configure webhooks / merge PRs | Yes | Yes | View + Manage + Merge (no webhook secret config) | Stripped |
| Manage Automations | Yes | Yes | No | Stripped |
| View full user directory | All users | Project collaborators | Project collaborators | Collaborators only; emails, departments, capacity, PTO & foreign `projectIds` masked |

### Separation of Duties & Isolation
- **Expense approvals:** The submitter cannot self-approve an expense when another active Admin/PM with access to that project exists (`403`).
- **Last-admin guard:** Demoting or disabling the last active Workspace Admin is rejected (`400`).
- **Project-scoped notifications:** Reminders, `@mentions`, expense approvals, meeting invites, and automation lead alerts are strictly filtered to active users with access to that project.

---

## File Upload & Download Security (`server/storage.ts`)
- **Magic-byte validation:** Every uploaded file (task attachment, vault document, meeting recording) is inspected by its first 512 bytes before acceptance — client-supplied `Content-Type` headers are never trusted.
- **Blocked content:** Executable binaries (`MZ`, `ELF`, `#!`), HTML, SVG, XML, and script files are rejected and unlinked immediately.
- **Path traversal prevention:** `LocalDiskStorage` verifies containment using `path.relative(baseDir, resolved)` (immune to sibling-directory prefix attacks like `/uploads_evil`).
- **Safe download headers:** Always emits `X-Content-Type-Options: nosniff` and RFC 5987 sanitized `Content-Disposition` (CRLF stripped; unsafe MIME types forced to `attachment`; `?download=1` forces download).

---

## Web & Webhook Hardening
- **Helmet CSP:** Restricts `script-src`, `style-src`, `img-src`, `media-src`, `connect-src`, `frame-src 'self'`, `frame-ancestors 'self'`, and `object-src 'none'`.
- **Signed Git Webhooks:** `POST /api/v1/webhooks/git/:projectId` requires a configured secret and verifies GitHub `X-Hub-Signature-256` (HMAC-SHA256 over raw body) or GitLab `X-Gitlab-Token` using `crypto.timingSafeEqual`. Unsigned payloads are rejected (`401`).
- **Strict PATCH allowlists:** Task updates use Zod `.strict()` schemas so protected arrays (`timeLogs`, `comments`, `attachments`, `activity`) cannot be mass-assigned.
- **XSS & CSV safety:** Markdown wiki renders via a safe React block parser (no `dangerouslySetInnerHTML`, blocks `javascript:` URLs); CSV exports neutralize leading `=`, `+`, `-`, `@` formulas.

---

## Production Deployment Checklist

- [ ] Set `NODE_ENV=production`, `ALLOW_DEMO_LOGIN=false`, `ALLOW_PUBLIC_REGISTRATION=false`
- [ ] Terminate TLS (Nginx / Caddy / Cloud Load Balancer) and set `COOKIE_SECURE=true`
- [ ] Set a strong `SEED_DEFAULT_PASSWORD` (or pre-provision Admin user)
- [ ] Mount `/app/data` on backed-up persistent storage
- [ ] Configure `RESEND_API_KEY` and `EMAIL_FROM` for real invitation and reminder emails
- [ ] Set a strong per-project webhook secret before connecting GitHub/GitLab webhooks
