# API Reference

All REST endpoints are prefixed with `/api/v1`. Authenticated routes require the HTTP-only `flowboard_sid` session cookie set by login or invite acceptance.

Project-scoped write endpoints accept an optional `X-Expected-Revision: <integer>` header (or `expectedRevision` body field) and return **HTTP `409 Conflict`** with `{ code: "OPTIMISTIC_LOCK_CONFLICT", currentRevision, workspace }` if the project was modified concurrently.

---

## Health & Authentication

| Method | Path | Auth / Perm | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Health check, schema version, email provider, demo flag |
| `GET` | `/api/v1/auth/config` | Public | Returns `{ allowDemoLogin, allowPublicRegistration, demoUsers }` |
| `POST` | `/api/v1/auth/login` | Public (rate-limited) | Email/password scrypt verification; sets `flowboard_sid` cookie |
| `POST` | `/api/v1/auth/register` | Public (gated) | Disabled (`403`) unless `ALLOW_PUBLIC_REGISTRATION=true`; creates user with `projectIds: []` |
| `POST` | `/api/v1/auth/accept-invite` | Public (rate-limited) | Activates an invited user via single-use `token` and sets password |
| `POST` | `/api/v1/auth/demo-login` | Public (gated) | Dev-only quick login (`403` when `allowDemoLogin=false`) |
| `POST` | `/api/v1/auth/logout` | Session | Revokes current session and clears cookie |
| `GET` | `/api/v1/auth/me` | `requireAuth` | Current user, session ID, and RBAC-sanitized workspace |
| `GET` | `/api/v1/auth/sessions` | `requireAuth` | Lists active sessions for current user |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | `requireAuth` | Revokes a specific session belonging to current user |

---

## Workspace, Calendar & Users

| Method | Path | Auth / Perm | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/workspace` | `requireAuth` | Full RBAC-sanitized workspace snapshot |
| `GET` | `/api/v1/calendar.ics` | `requireAuth` | RFC 5545 workspace calendar feed (meetings, milestones, tasks, PTO) |
| `PATCH` | `/api/v1/workspace/theme` | `requireAuth` | Persists `light` or `dark` theme |
| `POST` | `/api/v1/workspace/reset` | `canResetWorkspace` | Resets database to seed defaults |
| `POST` | `/api/v1/users` | `canManageUsers` | Invites (generates single-use token + email) or creates a user |
| `PATCH` | `/api/v1/users/:userId` | `canManageUsers` | Updates role, status, capacity, rate, PTO, or `projectIds` (blocks demoting last active Admin) |
| `DELETE` | `/api/v1/users/:userId` | `canManageUsers` | Deletes user and revokes sessions (blocks self-delete) |

---

## Projects, Board Columns, Views, Sprints, Milestones, Deliverables & Releases

All `/projects/:projectId/*` routes enforce `userCanAccessProject(req.user, projectId)` (`403` if unassigned).

| Method | Path | Perm | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects` | `canCreateProject` | Creates project (`software`, `client`, or `blank` template) |
| `PATCH` | `/api/v1/projects/:projectId` | `canEditProject` | Updates name, health, charter, budget, currency |
| `DELETE` | `/api/v1/projects/:projectId` | `canDeleteProject` | Deletes project |
| `POST` | `/api/v1/projects/:projectId/columns` | `canEditProject` | Adds a board column (`name`, `category`, `color`, `wipLimit`) |
| `PATCH` | `/api/v1/projects/:projectId/columns/:colId` | `canEditProject` | Updates column name, WIP limit, strict WIP flag, or color |
| `DELETE` | `/api/v1/projects/:projectId/columns/:colId` | `canEditProject` | Deletes an empty column (minimum 2 columns enforced) |
| `POST` | `/api/v1/projects/:projectId/saved-views` | `canEditTasks` | Saves board filter/swimlane preset |
| `DELETE` | `/api/v1/projects/:projectId/saved-views/:viewId` | `canEditTasks` | Deletes saved board view |
| `POST` | `/api/v1/projects/:projectId/sprints` | `canManageSprints` | Creates sprint (`name`, `goal`, `startDate`, `endDate`, `capacityPoints`) |
| `PATCH` | `/api/v1/projects/:projectId/sprints/:sprintId` | `canManageSprints` | Edits sprint, starts (returns `409 ACTIVE_SPRINT_EXISTS` without `closeOtherActive: true`), or completes with carry-over |
| `DELETE` | `/api/v1/projects/:projectId/sprints/:sprintId` | `canManageSprints` | Deletes an empty sprint |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/milestones[/:milestoneId]` | `canEditTasks` / `canEditProject` | Milestone CRUD |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/deliverables[/:delId]` | `canEditTasks` / `canApproveRequirements` / `canEditProject` | Formal deliverables CRUD + Admin/PM approval workflow |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/releases[/:releaseId]` | `canManageSprints` / `canEditProject` | Release / Fix Version CRUD (`unreleased`, `released`, `archived`) |

---

## Requirements, Wiki Docs & File Vault

| Method | Path | Perm | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:projectId/requirements` | `canManageRequirements` | Creates `REQ-XX` requirement with acceptance criteria |
| `PATCH` | `/api/v1/projects/:projectId/requirements/:reqId` | `canManageRequirements` | Updates requirement (`approved` requires `canApproveRequirements`) |
| `POST` | `/api/v1/projects/:projectId/requirements/:reqId/create-task` | `canEditTasks` | Generates a linked Story task pre-populated with acceptance criteria |
| `DELETE` | `/api/v1/projects/:projectId/requirements/:reqId` | `canApproveRequirements` | Deletes requirement |
| `POST/PUT/DELETE` | `/api/v1/projects/:projectId/docs[/:docId]` | `canEditDocs` | Markdown Wiki CRUD (auto-bumps version & saves snapshot on `PUT`) |
| `POST` | `/api/v1/projects/:projectId/docs/:docId/restore` | `canEditDocs` | Restores a prior doc snapshot version |
| `POST` | `/api/v1/projects/:projectId/files` | `canEditDocs` | Multipart upload (25 MB cap, magic-byte verified, auto-versioned) |
| `PATCH` | `/api/v1/projects/:projectId/files/:fileId` | `canEditDocs` | Updates folder/description or approval status (`approved`/`rejected` requires `canApproveRequirements`) |
| `DELETE` | `/api/v1/projects/:projectId/files/:fileId` | `canEditDocs` | Deletes file from vault and disk |
| `GET` | `/api/v1/files/:fileId` & `/api/v1/attachments/:attId` | `requireAuth` + project access | Authenticated stream (`?download=1` forces attachment disposition) |

---

## Tasks, Issues, Budget, Meetings, Repository, Automations & Notifications

| Method | Path | Perm | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/projects/:projectId/tasks` | `canEditTasks` | Creates issue (`task`, `story`, `bug`, `epic`); sets `reporterId` and `completedAt` if in Done |
| `PATCH` | `/api/v1/projects/:projectId/tasks/:taskId` | `canEditTasks` | Strict allowlist patch (cycle-checked `blockedBy`, `linkedIssues`, `fixVersionId`, `completedAt` tracking) |
| `POST` | `/api/v1/projects/:projectId/tasks/:taskId/move` | `canDragTasks` | Moves/reorders task across columns (enforces strict WIP limits & automations) |
| `POST` | `/api/v1/projects/:projectId/tasks/:taskId/clone` | `canEditTasks` | Clones issue with fresh key and `relates_to` link |
| `POST` | `/api/v1/projects/:projectId/tasks/bulk` | `canEditTasks` (`canDeleteTask` for delete) | Bulk `move`, `priority`, `assignee`, `sprint`, or `delete` |
| `DELETE` | `/api/v1/projects/:projectId/tasks/:taskId` | `canDeleteTask` | Deletes task and cleans dangling `blockedBy` references |
| `POST` | `/api/v1/projects/:projectId/tasks/:taskId/comments` | `canComment` | Adds comment and triggers project-scoped `@mention` notifications |
| `POST/PATCH` | `/api/v1/projects/:projectId/tasks/:taskId/time-logs[/:logId]` | `canLogTime` / `canApproveTimesheets` | Logs time and approves/rejects timesheet entries |
| `POST` | `/api/v1/projects/:projectId/tasks/:taskId/attachments` | `canEditTasks` | Multipart task attachment upload (10 MB cap, magic-byte verified) |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/issues[/:issueId]` | `canManageIssues` / `canDeleteTask` | RAID Issues/Risks CRUD (Security/Blocker resolution requires `canResolveSecurityIssues`) |
| `POST/PATCH` | `/api/v1/projects/:projectId/expenses[/:expId]` | `canAddExpense` / `canApproveBudget` | Expense ledger with two-step separation of duties |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/meetings[/:meetingId]` | `canManageMeetings` | Meetings CRUD with scoped invite notifications |
| `POST` | `/api/v1/projects/:projectId/meetings/:meetingId/recording` | `canManageMeetings` | Verified audio/video recording upload (25 MB cap) |
| `GET` | `/api/v1/projects/:projectId/meetings/:meetingId/ics` | `requireAuth` + project access | Timezone-accurate `.ics` meeting invite download |
| `POST` | `/api/v1/projects/:projectId/meetings/:meetingId/action-items[/:itemId/convert]` | `canConvertActionItems` | Adds action item or converts it into a board task |
| `PATCH` | `/api/v1/projects/:projectId/repo/config` | `canConfigureRepo` | Configures GitHub/GitLab remote and HMAC webhook secret |
| `POST` | `/api/v1/projects/:projectId/repo/prs[/:prId/merge]` | `canManageRepo` / `canMergePR` | Tracks PRs, marks merged, triggers `pr_merged` automations |
| `POST` | `/api/v1/webhooks/git/:projectId` | Signed HMAC/Token | Accepts signed GitHub (`X-Hub-Signature-256`) & GitLab (`X-Gitlab-Token`) webhooks; rejects unsigned calls (`401`) |
| `POST/PATCH/DELETE` | `/api/v1/projects/:projectId/automations[/:ruleId]` | `canManageAutomations` | Structured `WHEN → IF → THEN` automation rules CRUD |
| `PATCH` | `/api/v1/notifications/preferences` | `requireAuth` | Updates current user notification preferences |
| `PATCH` | `/api/v1/notifications/:notifId/read` & `read-all` | `requireAuth` | Marks notification(s) as read |
| `POST` | `/api/v1/reminders/run` | `requireAuth` | Runs deduplicated project-scoped reminder sweep |

---

## WebSocket Protocol (`/ws`)

- Authenticates on upgrade using the `flowboard_sid` cookie (closes with code `4001` if invalid).
- Server broadcasts:
  - `{ "type": "presence", "onlineUserIds": ["u1", "u2"] }`
  - `{ "type": "workspace_updated", "actorId": "...", "event": "...", "projectId": "p1", "onlineUserIds": [...], "timestamp": "..." }` (delivered only to users who have access to `projectId`).
