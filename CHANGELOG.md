# Changelog

All notable changes to **FlowBoard Enterprise** are documented in this file.

## [5.0.0] — 2026-12-04

### Added — Jira-Style UI & Agile Suite
- **Atlassian Design System Theme:** Remapped global theme tokens in `src/index.css` to Atlassian Blue (`#0C66E4`), Jira Light (`#F7F8F9` / `#172B4D`) and Dark (`#1D2125` / `#22272B`) neutral surfaces, crisp `3px`/`4px` radii, and shared Jira UI primitives (`IssueTypeIcon`, `PriorityIcon`, `StatusLozenge`).
- **Jira Workspace Navigation:** Redesigned `Sidebar` with square project avatar header, grouped menus (`Planning`, `Delivery`, `Knowledge & Ops`), and 2×2 always-accessible Quick Actions (`Task`, `Req`, `Upload`, `Meeting`), plus Jira breadcrumb `Topbar` with global `Create` button.
- **Board Upgrades:** Compact Jira cards, clickable avatar facepile filter, `Only My Issues` toggle, JQL-style query bar (`src/utils/jql.ts`), inline `+ Add Column` / delete empty column, inline quick-add bar, and inline-editable List view cells.
- **Two-Column Jira Issue Modal:** Wide dialog with breadcrumbs, subtasks progress bar, typed Linked Issues (`blocks / is blocked by / relates to / duplicates`), tabbed Activity (`All / Comments / History / Work log`), pinned Details panel (`Reporter`, `Fix Version`, `Issue Type`, `Watchers`), `Copy Link`, and `Clone Issue`.
- **Jira Backlog & Epic Timeline:** Epic filter rail and dense Jira rows in Backlog, plus collapsible `Group by Epic` bars in Timeline.
- **Releases & Agile Reports:** New `Releases` tab (Fix Versions, 3-segment progress bar, Markdown Release Notes export) and `Reports` tab (SVG Velocity Chart, Sprint Completion Report, Cumulative Status & Issue Type distribution).
- **Project Overview Control Panel:** 5-question hub with overall delivery bar, clickable KPI cards, `Attention Required` & `Coming Up Next` lists, **Deliverables & Approvals** workflow, and filterable **Project Activity Feed**.
- **Document Vault Upgrades:** Inline modal previews (PDF, images, audio, video, text), vault search, and `draft → in_review → approved / rejected` approval workflow.

### Fixed — Security & Correctness Hardening
- Disabled demo login by default in `NODE_ENV=production` and replaced predictable production seed passwords with a per-boot random secret when `SEED_DEFAULT_PASSWORD` is unset.
- Made `/api/v1/auth/register` invitation-only by default (`403`), stopped auto-assigning public signups to the first project, and added an **Accept Invite** tab to `AuthScreen`.
- Restricted `sanitizeWorkspaceForUser` user directory to project collaborators and masked emails, departments, capacity, PTO, and unauthorized `projectIds` for Client Viewers.
- Scoped reminder, `@mention`, expense, meeting, and automation notifications strictly to active users with project access.
- Added magic-byte file signature inspection (`server/storage.ts`) blocking HTML/SVG/scripts/executables disguised by MIME header, plus `path.relative` directory containment and `?download=1`.
- Fixed ICS timezone conversion (`server/ics.ts`) using 2-pass `Intl.DateTimeFormat` IANA conversion.
- Aligned Workspace Calendar weeks to Monday–Sunday, added midnight rollover refresh for `todayStr`, and added a project filter.
- Replaced interpolated sprint burndown with historical completion tracking via `task.completedAt`.
- Mapped closed-unmerged GitHub webhook PRs to `Closed` instead of `Open`.

## [4.0.0] — Initial Full-Stack Enterprise Release
- Express 5 + SQLite WAL (`node:sqlite`) backend with scrypt authentication, HTTP-only sessions, WebSocket presence/sync, optimistic locking, Requirements Register, Project File Vault, HTML5 meeting recording playback + `.ics`, signed GitHub/GitLab webhooks + real DORA metrics, EVM budgeting, Critical Path Gantt, and AST automations.
