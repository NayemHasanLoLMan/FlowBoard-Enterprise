# FlowBoard Enterprise

Full-lifecycle enterprise project management web application built with React 19, TypeScript, Vite, and Tailwind CSS v4.

## Features

- **Role-Based Access Control (RBAC)**: Admin, Project Manager, Developer, and Client Viewer personas with per-project access matrix and quick role switcher.
- **Executive Portfolio Dashboard**: Cross-project KPIs, project health cards, resource utilization, and CSV/JSON audit log export.
- **10 Modular Project Views**: Overview (charter, health, milestones), Kanban & List Board (drag-and-drop, WIP limits, filters), 30-day Timeline (Gantt with Today marker), Issues & Risks, Markdown Docs Wiki, Resources & Timesheets, Budget & Expense Ledger (with CSV export), Meetings & Recordings (waveform player + action item conversion), Repository & DevOps (CI/CD + PR merge), and Live Workflow Automations.
- **Command Palette (`Ctrl+K` / `Cmd+K`)**: Global fuzzy search across projects, tasks, issues, docs, and actions.
- **Live Time Tracking & Persistence**: Per-task live timer, manual time entries, dark/light theme, and versioned `localStorage` persistence with error boundary recovery.

## Scripts

```bash
npm install
npm run dev        # Start local dev server
npm run test       # Run Vitest unit tests
npm run typecheck  # Strict TypeScript check
npm run build      # Production build
```
