# FlowBoard Enterprise v4.0

Production-ready, full-stack enterprise project management platform built with **React 19, TypeScript, Vite, Tailwind CSS v4, Express 5, SQLite (`node:sqlite` WAL), Zod, Helmet, WebSockets, and `@dnd-kit`**.

## Key Capabilities

- **Real Authentication & Server-Enforced RBAC**: Scrypt password hashing with per-user salts, HTTP-only signed session cookies (`flowboard_sid`), active session management/revocation, and strict server-side RBAC field masking (external Client Viewers never receive hourly rates, budgets, expenses, repo metadata, or unauthorized audit entries in API responses).
- **Real-Time Multi-Tab Sync & Notifications**: Authenticated WebSocket hub (`/ws`) with live online presence indicators, instant workspace refresh across tabs, and an interactive Notification Center (`@mentions`, assignments, expense approvals, automation alerts).
- **Executive Portfolio & Compliance**: Cross-project KPIs, real weekly utilization metrics, searchable immutable ISO-8601 UTC audit trail, and CSV/JSON export protected against spreadsheet formula injection.
- **10 Full-Stack Enterprise Project Modules**:
  - **Overview**: Charter, health controls, sprint velocity & workflow charts, strategic epics, and sorted milestones.
  - **Board & Tasks**: Accessible keyboard/pointer/touch `@dnd-kit` Kanban with vertical sorting, swimlanes (Priority/Assignee/Epic), Sprint/Backlog filters, Strict/Soft WIP limits, bulk multi-select actions, and full-parity List view.
  - **Interactive Gantt + Critical Path (CPM)**: Zoom (`Week`/`Month`/`Quarter`), horizontal pan, inline date shifting & duration extension, dependency tracking, and Critical Path zero-slack highlighting.
  - **Issues & Risks (RAID)**: Likelihood × Impact scoring (`1–25`), mitigation plans, severity/type filters, and clickable task links.
  - **Versioned Knowledge Base**: Safe GFM Markdown renderer (code blocks, ordered/unordered lists, links), split live preview, and persisted version snapshots with one-click restore.
  - **Resources & Timesheets**: 4-week cross-project PTO-adjusted utilization heatmap and manager timesheet approval queue.
  - **Budget & EVM**: Earned Value Management (`CPI`, `SPI`, `EAC`), CapEx/OpEx ledger, two-step approval separation of duties, decimal support, and safe CSV export.
  - **Meetings**: Schedule upcoming/recorded sessions, accessible playback scrubber with real duration readout, action item capture, and one-click task conversion with deep links.
  - **Repository & DevOps**: DORA metrics, PR lifecycle with task selector & auto-close automation on merge, CI/CD deploys, and an HMAC-SHA256 verified inbound Git webhook endpoint (`POST /api/v1/webhooks/git/:projectId`).
  - **Structured AST Automations**: Server-executed `WHEN → IF → THEN` rule builder with execution history logs.

## Scripts

```bash
npm install
npm run dev        # Run API + WebSocket server (:4000) & Vite frontend (:5173)
npm run typecheck  # Strict TypeScript check (frontend + backend)
npm run lint       # ESLint 9 check across src/ and server/
npm run test       # Run unit, backend API integration, and React UI tests
npm run build      # Typecheck + production Vite bundle
npm run start      # Run production Express server serving API, WS & dist/ on :4000
```

## Production Deployment

- Copy `.env.example` to `.env` and set `ALLOW_DEMO_LOGIN=false` and `COOKIE_SECURE=true` behind TLS.
- Build and launch via Docker: `docker compose up --build -d` (includes an optional PostgreSQL profile with Row-Level Security DDL in `server/postgres-schema.sql`).
