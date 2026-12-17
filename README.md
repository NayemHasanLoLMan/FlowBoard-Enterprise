# FlowBoard Enterprise v5.0

Full-stack **delivery and governance platform for client-facing engineering teams**, styled with the **Warm Drafting Studio (Terracotta Ink)** design system and built on **React 19, TypeScript, Vite 6, Tailwind CSS v4, Express 5, Neon Serverless PostgreSQL (production) / Node.js SQLite (local dev), Vercel Private Blob, Zod, Helmet, and `@dnd-kit`**.

---

## Documentation Index

| Document | Contents |
| :--- | :--- |
| [docs/DESIGN_SYSTEM.md](./docs/DESIGN_SYSTEM.md) | Commercial PM UX benchmark, Drafting Studio tokens, typography, motion system, skeletons, and responsive specs |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | System diagram, repository map, data model, optimistic locking, WebSocket sync, and scaling path |
| [docs/API.md](./docs/API.md) | Complete REST (`/api/v1/*`) and WebSocket (`/ws`) API reference with RBAC permissions |
| [docs/SECURITY.md](./docs/SECURITY.md) | Authentication, RBAC role matrix, viewer field masking, upload signature checks, and production checklist |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Local development setup, Git branching, Conventional Commits, and pre-PR checks |
| [CHANGELOG.md](./CHANGELOG.md) | Release history from v4.0 to v5.0 |

---

## Key Capabilities

### Delivery & Governance Workspace (Warm Drafting Studio Design System)
- **Multi-Tenant Cloud Workspaces & Platform Super Admin**: Isolated per-team organizations in Neon PostgreSQL, self-service workspace signup, one-click copyable invite links (`/?invite=<token>`), self-serve password recovery, and a Platform Super Admin console (`/super-admin`) with cross-tenant account/session/storage telemetry.
- **Daily-Driver Speed**: `⌘K` Command Palette, Linear/Jira keyboard shortcuts (`?`, `C`, `G+T`, `G+B`, `G+S`, `G+C`, `G+P`, `G+M`), Undo toasts on task moves & deletions, role-aware sidebar defaults, native Browser Push notifications, and installable PWA manifest.
- **Board, Inline List & Jira/CSV Importer**: `@dnd-kit` Kanban with clickable avatar facepile, `Only My Issues`, JQL-style query bar, inline `+ Add Column`, Strict/Soft WIP limits, inline Quick Add bar, saved views, bulk actions, and **CSV / Jira CSV task import** (`POST /api/v1/projects/:id/tasks/import`).
- **Slide-Over Issue Detail Drawer**: Breadcrumbs, subtasks progress bar, typed **Linked Issues** + cycle-safe blockers, **Custom Fields** key-value editor, attachments, **Rich Markdown Comments with Emoji Reactions**, and pinned Details panel with `Clone Issue`.
- **Backlog, Sprints & Critical-Path Timeline**: Epic filter rail, sprint capacity & carry-over, real historical daily burndown, Critical Path zero-slack highlighting, and inline Gantt shifting/resizing.
- **Releases & Agile Reports**: Fix Versions, Markdown Release Notes export, Velocity Chart, and Sprint Completion Report.

### Built-In Enterprise Modules (No Add-Ons Required)
- **Requirements Register**: Traceable `REQ-XX` specs (`functional / non_functional / constraint`), approval workflow, acceptance criteria checklists, and one-click task generation.
- **Pages & Document Vault**: Versioned GFM Markdown Wiki with snapshot restore + categorized Project File Vault backed by **Vercel Private Blob** (production) or local disk (dev) with inline preview and approval workflow.
- **Meetings & Recordings**: Timezone-aware schedule, verified audio/video recording playback with chapter seeking, action items → tasks, and `.ics` calendar feeds.
- **Issues & Risks (RAID)**: Likelihood × Impact scoring (`1–25`), mitigation plans, and task links.
- **People, Budget & EVM**: 4-week PTO-adjusted utilization heatmap, timesheet approvals, Earned Value Management (`CPI`, `SPI`, `EAC`), two-step expense separation of duties, and server-side masking for Developer & Client Viewer roles.
- **Code, Signed Webhooks & Outbound Alerts**: Signed GitHub (`X-Hub-Signature-256`) and GitLab (`X-Gitlab-Token`) webhooks with honest DORA metrics + SSRF-safe HTTPS outbound automation webhooks (Slack / Teams / Discord).
- **Scheduled Reminders**: Vercel Cron endpoint (`GET /api/v1/cron/reminders`, `CRON_SECRET`-authenticated) + visibility-aware 15s auto-sync on serverless (WebSockets on self-hosted Node).

---

## Repository Layout

```text
Project-Management/
├── .github/
│   ├── PULL_REQUEST_TEMPLATE.md
│   └── workflows/ci.yml           # CI: typecheck, lint, test, build, npm audit
├── docs/
│   ├── ARCHITECTURE.md            # System design, data model, WS sync & scaling
│   ├── API.md                     # Full REST & WebSocket endpoint reference
│   └── SECURITY.md                # Auth, RBAC matrix, upload checks & hardening
├── api/
│   └── index.ts                   # Vercel Serverless Function entrypoint
├── server/
│   ├── index.ts                   # Self-hosted HTTP + WebSocket entrypoint
│   ├── app.ts                     # Express 5 API, Zod validation, CSRF/CSP, RBAC & webhooks
│   ├── auth.ts                    # Scrypt hashing, sessions & RBAC workspace sanitizer
│   ├── store.ts                   # Shared FlowBoardStore contract + starter templates
│   ├── postgres-db.ts             # Production Neon Serverless PostgreSQL store + advisory DDL lock
│   ├── db.ts                      # Local dev / test SQLite WAL store (full feature parity)
│   ├── storage.ts                 # Vercel Private Blob & local disk storage + magic-byte checks
│   ├── ics.ts                     # Timezone-aware RFC 5545 .ics calendar generator
│   ├── reminders.ts               # Multi-org deduplicated deadline/sprint/meeting sweeps
│   ├── email.ts                   # Pluggable Resend / console email transport
│   └── api.test.ts                # Backend API, multi-tenant, RBAC & security integration tests
├── src/
│   ├── App.tsx                    # Workspace shell, keyboard shortcuts, undo toasts & routes
│   ├── index.css                  # Tailwind v4 + Warm Drafting Studio (Terracotta Ink) tokens
│   ├── types/index.ts             # Shared domain TypeScript interfaces
│   ├── constants/rbac.ts          # 4-role permission matrix & metadata
│   ├── context/                   # WorkspaceContext (WS + URL sync) & TimerContext
│   ├── services/api.ts            # Typed fetch client with X-Expected-Revision tracking
│   ├── data/seed.ts               # Local demo seed data
│   ├── utils/                     # jql.ts, dates.ts, financials.ts, scheduling.ts, automations.ts, export.ts
│   └── components/
│       ├── common/                # JiraPrimitives, CommandPalette, ModalShell, ConfirmDialog, ToastStack
│       ├── drawer/                # Two-column Jira TaskDetailDrawer
│       ├── layout/                # Sidebar, Topbar, AuthScreen
│       ├── modals/                # NewTask, NewProject, NewIssue, NewExpense, NewRule modals
│       ├── project/               # Overview, Board, Sprints, Requirements, Timeline, Releases, Reports, Issues, Docs, Meetings, Resources, Budget, Repo, Automations
│       └── views/                 # TodayHome, PortfolioDashboard, CalendarView, MyWorkView, TeamPermissionsView
├── .env.example                   # Documented environment variables
├── .gitattributes                 # Normalized LF line endings
├── Dockerfile                     # Multi-stage production container build
├── docker-compose.yml             # Production container orchestration with persistent volume
├── CHANGELOG.md
└── CONTRIBUTING.md
```

---

## Quick Start

Requires **Node.js `>= 22.5.0`** (uses built-in `node:sqlite`).

```bash
npm install
cp .env.example .env
npm run dev
```

- **Frontend (Vite):** http://localhost:5173
- **API & WebSockets:** http://localhost:4000
- **Local Dev Seed Login** (when `ALLOW_DEMO_LOGIN=true` in development): `alex@flowboard.io` / `FlowBoard2026!`

### Scripts

```bash
npm run dev        # Run Express API/WS (:4000) + Vite frontend (:5173)
npm run typecheck  # Strict TypeScript check across src/ and server/
npm run lint       # ESLint 9 check across src/ and server/
npm test           # Run Vitest unit, backend API integration, and React UI tests
npm run build      # Typecheck + production Vite bundle (dist/)
npm run check      # Full verification: typecheck + lint + test + build
npm run start      # Serve production API, WebSockets, and dist/ on :4000
```

---

## Production Deployment

1. Copy `.env.example` to `.env` and configure production values:
   - `NODE_ENV=production`
   - `ALLOW_DEMO_LOGIN=false` (default in production)
   - `ALLOW_PUBLIC_REGISTRATION=false` (invitation-only default)
   - `COOKIE_SECURE=true` (behind HTTPS/TLS)
   - `SEED_DEFAULT_PASSWORD=<unique-strong-secret>` (for initial empty DB seed)
   - Optional: `RESEND_API_KEY`, `EMAIL_FROM`, `GIT_WEBHOOK_SECRET`
2. Build and launch via Docker:

```bash
docker compose up --build -d
```

SQLite database files and uploaded vault/media files persist in the `flowboard_data` volume mounted at `/app/data`.
