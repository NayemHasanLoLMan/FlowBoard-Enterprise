# Contributing to FlowBoard Enterprise

## Prerequisites

- **Node.js `>= 22.5.0`** (required for built-in `node:sqlite`)
- **npm** (ships with Node.js)

## Local Setup

```bash
git clone https://github.com/NayemHasanLoLMan/Project-Management.git
cd Project-Management
cp .env.example .env
npm install
npm run dev
```

- Frontend (Vite dev server): http://localhost:5173
- Backend API + WebSockets: http://localhost:4000

## Git Workflow & Commit Conventions

1. Create a short-lived branch from `main`:
   - `feat/<short-name>` — new capability
   - `fix/<short-name>` — bug or security fix
   - `docs/<short-name>` — documentation only
   - `refactor/<short-name>` — internal cleanup without behavior change
2. Write clear [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat(board): add JQL query bar and avatar facepile filters`
   - `fix(ics): convert meeting times using IANA timezone`
   - `docs: document v5.0 API endpoints and security model`
3. Run the full verification suite before opening a PR:

```bash
npm run check
```

(`npm run check` runs `typecheck`, `lint`, `vitest run`, and `vite build`.)

## Engineering Rules

- **Server-enforced security first:** Never rely on hiding UI buttons alone — enforce `requireAuth`, `requirePerm`, `userCanAccessProject`, and Zod allowlists in `server/app.ts` and `server/auth.ts`.
- **Optimistic locking:** Pass `projectId` to `request(...)` in `src/services/api.ts` so `X-Expected-Revision` prevents silent overwrites.
- **No synthetic metrics:** Keep DORA, burndown, velocity, and EVM strictly derived from real stored records.
- **Test non-trivial changes:** Add domain unit tests in `src/utils/domain.test.ts`, backend integration tests in `server/api.test.ts`, or React UI tests in `src/components/ui.test.tsx`.
