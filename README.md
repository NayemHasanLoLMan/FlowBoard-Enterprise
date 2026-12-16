# FlowBoard Enterprise v5.0

Full-stack enterprise project management and delivery platform styled with the **Drafting Studio** design system, built with **React 19, TypeScript, Vite 6, Tailwind CSS v4, Express 5, Neon PostgreSQL / Node.js SQLite (`node:sqlite`), Vercel Blob, Zod, Helmet, WebSockets, and `@dnd-kit`**.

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

### Jira-Style Agile Workspace & Atlassian Design System
- **Workspace Shell**: `My Dashboard` (Today Command Home), `All Projects` (Executive Portfolio), `Calendar` (Monday–Sunday workspace grid + project filter + `.ics` feed), `My Work & Time`, and `My Team & RBAC`.
- **Project Navigation (`Planning / Delivery / Knowledge & Ops`)**: Square project avatar header, live module counters, RBAC lock indicators, and always-accessible 2×2 **Quick Actions** (`Task`, `Req`, `Upload`, `Meeting`).
- **Summary (Control Panel Hub)**: 5-question overview with overall delivery bar, clickable KPI cards, `Attention Required` & `Coming Up Next` lists, **Deliverables & Approvals**, Milestones, and a filterable **Project Activity Feed**.
- **Board & Inline List**: `@dnd-kit` Kanban with Jira cards (`IssueTypeIcon`, `PriorityIcon`, Epic/Release pills), clickable **avatar facepile**, `Only My Issues`, **JQL-style query bar** (e.g., `type = bug AND priority = high AND assignee = marcus`), inline **`+ Add Column`**, Strict/Soft WIP limits, inline Quick Add bar, saved views, bulk actions, and inline-editable List cells.
- **Two-Column Issue Detail Modal**: Breadcrumbs, subtasks progress bar, typed **Linked Issues** (`blocks / is blocked by / relates to / duplicates`) + cycle-safe blockers, attachments, **Tabbed Activity** (`All | Comments | History | Work log`), pinned Details panel (`Assignee`, `Reporter`, `Issue Type`, `Priority`, `Sprint`, `Epic`, `Fix Version`, `Story Points`, `Time Logged`, `Labels`, `Watchers`), `Copy Link`, and **Clone Issue**.
- **Backlog & Sprints**: Epic filter rail, dense Jira issue rows, sprint capacity tracking, carry-over on completion, and **real historical daily burndown** derived from `task.completedAt`.
- **Timeline (Gantt + CPM)**: Collapsible **Group by Epic** bars, Critical Path zero-slack highlighting, `Week / Month / Quarter` zoom, and inline date shifting/resizing.
- **Releases & Agile Reports**: Fix Version management (`unreleased / released / archived`), 3-segment Jira progress bars, Markdown Release Notes export, SVG **Velocity Chart**, **Sprint Completion Report**, and **Cumulative Status / Issue Type Mix**.

### Built-In Enterprise Modules (No Add-Ons Required)
- **Requirements Register**: Traceable `REQ-XX` specs (`functional / non_functional / constraint`), approval workflow, acceptance criteria checklists, and one-click task generation.
- **Pages & Document Vault**: Versioned GFM Markdown Wiki with snapshot restore + categorized Project File Vault with **inline preview modal** (PDF, images, audio, video, text), search, version bumping, and document approval workflow.
- **Meetings & Recordings**: Schedule with timezone, attendees, agenda, and join link; upload verified audio/video recordings for native HTML5 playback with chapter seeking; action items → tasks; timezone-accurate `.ics` invites.
- **Issues & Risks (RAID)**: Likelihood × Impact scoring (`1–25`), mitigation plans, and task links.
- **People, Budget & EVM**: 4-week PTO-adjusted utilization heatmap, timesheet approvals, Earned Value Management (`CPI`, `SPI`, `EAC`), two-step expense separation of duties, and formula-safe CSV export.
- **Code & Signed Webhooks**: Signed GitHub (`X-Hub-Signature-256`) and GitLab (`X-Gitlab-Token`) webhook ingestion for `push`, `pull_request` (including `Closed` unmerged PRs), `check_run`, and `deployment_status`, with honest DORA metrics computed strictly from stored deployments.
- **Structured Automations**: Server-executed `WHEN → IF → THEN` rules with run history logs.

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
├── server/
│   ├── index.ts                   # HTTP + WebSocket entrypoint
│   ├── app.ts                     # Express 5 API, Zod validation, RBAC & webhooks
│   ├── auth.ts                    # Scrypt hashing, sessions & RBAC workspace sanitizer
│   ├── db.ts                      # SQLite WAL persistence, optimistic locking & seed
│   ├── storage.ts                 # Magic-byte upload validation & safe file streaming
│   ├── ics.ts                     # Timezone-aware RFC 5545 .ics calendar generator
│   ├── reminders.ts               # Deduplicated project-scoped deadline/meeting sweeps
│   ├── email.ts                   # Pluggable Resend / console email transport
│   ├── postgres-schema.sql        # Reference PostgreSQL + RLS DDL for future migration
│   └── api.test.ts                # Backend API, auth, RBAC & security integration tests
├── src/
│   ├── App.tsx                    # Workspace shell & route/modal orchestration
│   ├── index.css                  # Tailwind v4 + Atlassian Design System tokens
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
