# Architecture Guide

## High-Level System Design

```mermaid
flowchart LR
  subgraph Client["React 19 + Vite SPA (src/)"]
    UI["Jira-Styled Views & Modules"]
    Ctx["WorkspaceContext + TimerContext"]
    ApiClient["src/services/api.ts\n(X-Expected-Revision)"]
    UI --> Ctx --> ApiClient
  end

  subgraph Server["Express 5 + WebSocket Server (server/)"]
    Auth["server/auth.ts\n(scrypt + cookies + RBAC sanitizer)"]
    Routes["server/app.ts\n(Zod schemas + Optimistic Locking)"]
    WS["WebSocket Hub (/ws)\n(project-scoped broadcasts)"]
    Rem["server/reminders.ts\n(5-min deduped sweep)"]
    Store["server/storage.ts\n(magic-byte validator + disk stream)"]
    Mail["server/email.ts\n(Resend or console)"]
    Routes --> Auth
    Routes --> Store
    Routes --> WS
    Rem --> Mail
  end

  subgraph Data["Persistence (/app/data)"]
    SQLite[("SQLite WAL\n(flowboard.db)")]
    Disk[("Local Uploads\n(data/uploads)")]
  end

  ApiClient -- "HTTPS JSON / FormData" --> Routes
  Ctx <-- "WS presence & workspace_updated" --> WS
  Routes --> SQLite
  Rem --> SQLite
  Store --> Disk
```

---

## Frontend Architecture (`src/`)

- **Design System (`src/index.css`, `src/components/common/JiraPrimitives.tsx`)**:
  - Tailwind CSS v4 `@theme` maps the primary accent scale to Atlassian Blue (`#0C66E4`) and neutral surfaces to Jira Light (`#F7F8F9` / `#172B4D`) and Jira Dark (`#1D2125` / `#22272B`) with `3px`/`4px` corners.
  - Shared primitives (`IssueTypeIcon`, `PriorityIcon`, `StatusLozenge`) keep Board, Backlog, List, Timeline, Releases, Reports, and Issue Modal visually unified.
- **State & Real-Time Sync (`src/context/WorkspaceContext.tsx`)**:
  - Single server-authoritative `WorkspaceData` snapshot fetched via `/api/v1/auth/me` and refreshed automatically when another user triggers a `workspace_updated` WebSocket event.
  - URL path synchronization (`/today`, `/portfolio`, `/calendar`, `/my-work`, `/team`, `/projects/:id/:tab`, `/projects/:id/tasks/:taskId`) with browser history support.
  - Live time tracker isolated in `src/context/TimerContext.tsx` so 1-second timer ticks never re-render the main workspace tree.
- **Optimistic Locking Client (`src/services/api.ts`)**:
  - Tracks `project.revision` per project in memory and attaches `X-Expected-Revision` on every project mutation.
  - On HTTP `409 OPTIMISTIC_LOCK_CONFLICT`, the server returns a fresh sanitized workspace payload so the client refreshes cleanly without silent overwrites.
- **Pure Domain Utilities (`src/utils/`)**:
  - `jql.ts` — JQL-style filter parser (`status`, `priority`, `assignee`, `reporter`, `type`, `sprint`, `epic`, `version`, `label`, `key`, `points` with `=`, `!=`, `~`, `>=`, `<=`, `>`, `<`, `AND`, and `sprint = active`).
  - `scheduling.ts` — Dependency cycle detection (`hasDependencyCycle`) and Critical Path Method (`computeCriticalPath`).
  - `financials.ts` — Earned Value Management (`PV`, `EV`, `AC`, `CPI`, `SPI`, `EAC`) and labor/expense aggregation.
  - `automations.ts` — Structured `WHEN → IF → THEN` rule evaluator with run logs.
  - `dates.ts` — Local calendar date utilities (Monday–Sunday week bounds, avoiding UTC midnight shifts).
  - `export.ts` — RFC-safe CSV serializer with spreadsheet formula injection neutralization.

---

## Backend Architecture (`server/`)

- **Database (`server/store.ts`, `server/db.ts`, `server/postgres-db.ts`)**:
  - Uses `PostgresStore` (`pg` against Neon Serverless PostgreSQL) whenever `DATABASE_URL` or `DATABASE_URL_POOLED` is set, and falls back to Node.js native `node:sqlite` (`DatabaseSync`, WAL mode) for local development and tests.
  - Real relational tables for `meta`, `organizations`, `users`, `sessions`, `invite_tokens`, `api_tokens`, `totp_challenges`, `projects`, `project_secrets`, `audit_log`, `notifications`, `files`, `sent_reminders`, and `rate_limits`.
  - Project aggregate entities (columns, sprints, epics, releases, requirements, milestones, deliverables, tasks, issues, docs, files, expenses, meetings, repo, automations) are stored in `projects.data_json` guarded by an integer `revision` column for optimistic concurrency control (`OptimisticLockError` → HTTP `409`), plus indexed `portal_token_hash` / `portal_enabled` / `portal_expires_at` columns for zero-leak client portal lookups.
  - Sensitive credentials (`users.totp_secret`, `project_secrets.webhook_secret`) are encrypted at rest with HKDF-SHA256 + AES-256-GCM using `AUTH_SECRET`.
- **RBAC Sanitization (`server/auth.ts`)**:
  - Every workspace response passes through `sanitizeWorkspaceForUser` before serialization.
  - Unauthorized projects, budgets, expenses, repo details, automations, restricted audit categories, and non-collaborator user records are stripped on the server.
- **Uploads & Media (`server/storage.ts`)**:
  - `multer` buffers uploads in memory (after pre-multer auth & rate-limit checks), followed immediately by `validateUploadedBuffer()` extension-allowlist + magic-byte inspection. Files persist to Vercel Private Blob (`BLOB_READ_WRITE_TOKEN`) in production or `UPLOADS_DIR` locally.
  - Downloads enforce `path.relative` directory containment, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and RFC 5987 `Content-Disposition`.
- **Calendar & Reminders (`server/ics.ts`, `server/reminders.ts`)**:
  - `formatIcsDateTime()` uses 2-pass `Intl.DateTimeFormat` to convert local IANA meeting times accurately to UTC.
  - `runReminderSweep()` runs every 5 minutes (and on-demand via `POST /api/v1/reminders/run`) with DB-backed deduplication (`sent_reminders`) and strict project-access checks.

---

## Scaling Path (Future Infrastructure)

When outgrowing single-node SQLite + local disk:
1. Normalize high-churn project aggregate arrays (tasks, requirements, deliverables, releases, meetings) into dedicated PostgreSQL tables keyed by `project_id` and `org_id`.
2. Move background reminders, digest emails, and outbound webhooks to a durable queue (Redis + BullMQ or Vercel Queues).
3. Add an ephemeral PostgreSQL service to CI alongside the fast SQLite unit/integration suite.
