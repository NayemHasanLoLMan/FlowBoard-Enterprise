# FlowBoard Design & Motion System ("Drafting Studio")

FlowBoard uses the **Drafting Studio** design system — an architectural, high-legibility workspace built to compete directly with commercial project management platforms (Linear, Plane, Notion, Height) while preserving all 14 enterprise delivery modules without visual overwhelm.

---

## 1. Commercial UX Benchmark & Principles

Research across leading commercial project management platforms converges on five core UX principles implemented in FlowBoard:

| Benchmark Pattern | How Commercial Leaders Do It | How FlowBoard Implements It |
| :--- | :--- | :--- |
| **Calm High-Density Canvas** | Neutral warm/cool surfaces with a single reserved primary accent so status badges and blockers read immediately | Warm graphite neutral ramp (`#F9F8F6` light / `#141413` dark) + single **Terracotta Ink** primary accent (`#B54216` / `#DD774D`) |
| **Progressive Disclosure** | Keep daily tools visible, collapse secondary modules, make everything 1 keystroke away | Collapsible sidebar groups (`Planning` open by default; `Delivery` & `Knowledge & operations` expand on demand or auto-open on active route) + `⌘K` / `Ctrl K` Command Palette |
| **Zero-Overwhelm First Run** | Guided empty states instead of blank dashboards | Interactive 3-step **Getting Started** checklist (`01 Add a task`, `02 Plan your sprint`, `03 Invite your team`) shown automatically when open tasks = 0 |
| **Perceived Speed & Structural Loading** | Layout-matched shimmer skeletons and hairline progress indicators instead of blocking spinners | `WorkspaceSkeleton` mirroring exact Sidebar (256px) + Topbar (56px) + KPI/grid geometry (zero CLS) + 2px topbar indeterminate busy hairline during mutations |
| **Physics-Driven Micro-Motion** | Short, GPU-only easing (`160–320ms`), tactile press feedback, strict `prefers-reduced-motion` | Pure CSS motion system (`cubic-bezier(0.16, 1, 0.3, 1)`) strictly gated behind `@media (prefers-reduced-motion: no-preference)` |

---

## 2. Color System

All surface, border, and accent tokens are defined in [`src/index.css`](../src/index.css).

### Neutrals (Warm Graphite Ramp)
- **Light Canvas:** `#F9F8F6` (`slate-50`)
- **Light Surface (Cards / Topbar):** `#FFFFFF`
- **Light Secondary Surface (Sidebar / Table Headers):** `#F3F1ED` (`slate-100`)
- **Light Hairline Border:** `#E6E3DC` (`slate-200`)
- **Light Primary Ink:** `#1C1B19` (`slate-900`)
- **Light Muted Ink:** `#6E6A63` (`slate-500`)
- **Dark Canvas:** `#141413` (`slate-950`)
- **Dark Surface:** `#1B1A18` (`slate-900`)
- **Dark Border:** `#2D2B27` (`slate-800`)

### Primary & Semantic Accents
- **Terracotta Ink (Primary Action / Focus):** `#B54216` (hover `#983610`) in light mode; `#DD774D` in dark mode — mapped to the `indigo-*` Tailwind v4 theme slot so one token governs the entire app.
- **Semantic Status Colors (Reserved for Meaning Only):**
  - On Track / Done: Emerald (`#059669`)
  - At Risk / Pending: Amber (`#D97706`)
  - Overdue / Blocked / Error: Rose (`#E11D48`)

### Unslop Guardrails
- Zero purple/multi-hue gradients, zero glowing orbs, zero colored shadows.
- Zero `Sparkles` icons on non-AI actions.
- Zero `uppercase tracking-wider` micro-labels (use sentence-case `12px` labels or tabular `Geist Mono` stamps).

---

## 3. Typography & Hierarchy

Loaded via Google Fonts in [`index.html`](../index.html):

| Role | Font Family | Scale & Usage |
| :--- | :--- | :--- |
| **Display Headings** | `Newsreader` (serif) | `30px` (`text-3xl`, weight `400`, tracking `-0.02em`) on primary page titles (`Today`, `Portfolio`, Auth hero) |
| **UI & Body** | `Geist` (sans-serif) | `15px` header titles, `14px` card titles, `13px` sidebar/table rows, `12px` controls and metadata |
| **Stamps, Keys & Metrics** | `Geist Mono` (monospace) | `11–12px` with `tabular-nums` for issue keys (`FB-12`), dates, points, percentages, currency, and keyboard keycaps |

---

## 4. Button Sizes, Spacing & Radius

### Button Tiers
- **Small (`sm`):** `h-7 px-2.5 rounded-md text-xs font-medium` — inline table exports (`CSV`/`JSON`), compact join buttons.
- **Default (`md`):** `h-8 px-3 rounded-lg text-xs font-medium` — topbar `Create`, sidebar actions, search trigger.
- **Large (`lg`):** `h-9 px-3.5 rounded-lg text-xs font-medium` (or `h-10` on auth forms) — page-level primary CTAs (`Workspace calendar`, `Sign in`).
- **Tactile Feedback:** Primary CTA buttons apply `active:scale-[0.98]` with `transition-[background-color,transform]`. Never use `transition-all`.

### Spacing & Radius Grid (4px Base)
- **Nested Radii:** Badges/inputs `rounded-md` (`6px`) → buttons/items `rounded-lg` (`8px`) → cards `rounded-xl` (`12px`) → modals/drawers/panels `rounded-2xl` (`16px`).
- **Section Rhythm:** Page containers use `p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6`; card padding is `p-5` (`20px`); grids use `gap-4` (`16px`) for KPIs/cards and `gap-6` (`24px`) for main layout columns.

---

## 5. Motion & Interaction System

All keyframes live in [`src/index.css`](../src/index.css), animate **only GPU-composited properties** (`transform`, `opacity`), and are strictly wrapped in `@media (prefers-reduced-motion: no-preference)`.

| Utility Class | Duration & Curve | Purpose |
| :--- | :--- | :--- |
| `.fb-view-enter` | `200ms cubic-bezier(0.16, 1, 0.3, 1)` | Subtle `6px` lift + fade on workspace/tab view switches |
| `.fb-stagger` | `35ms` stagger (up to 6 items) | Cascading entrance for KPI tiles, project cards, and onboarding steps |
| `.fb-card-interactive` | `180ms` ease-out (`-1px` lift) | Tactile hover elevation + crisp border highlight on clickable cards |
| `.fb-modal-backdrop` / `.fb-modal-enter` | `150ms` / `200ms` | Smooth backdrop fade + scale (`0.98 → 1`) modal entrance |
| `.fb-drawer-enter` | `240ms cubic-bezier(0.16, 1, 0.3, 1)` | Focused entrance for the two-column Task Detail modal |
| `.fb-popover-enter` | `150ms` (`top right` origin) | Crisp dropdown reveal for Notification Center |
| `.fb-toast-enter` / `.fb-toast-progress` | `220ms` / `4s` linear | Toast slide-in with subtle bottom countdown hairline |
| `.fb-shimmer` | `1.6s` linear sweep | Directional shimmer inside `WorkspaceSkeleton` (replaces generic pulse) |
| `.fb-topbar-loader` | `1.2s` ease-in-out | 2px Terracotta hairline along the topbar during live API mutations |
| `.fb-progress-fill` | `450ms cubic-bezier(0.16, 1, 0.3, 1)` | Smooth bar transitions on sprint, project, subtask, and utilization meters |
| **Kanban Drag Physics** | `180ms` drop curve | Lifted `rotate-[1.2deg] scale-[1.02]` preview card + highlighted drop column ring |

### Keyboard Flow
- `⌘K` / `Ctrl K` — Open global Command Palette (`↑↓` navigate, `↵` open, `Esc` close).
- `C` — Create a new task from anywhere outside text inputs.

---

## 6. Responsive Architecture

- **Desktop (`>= 1024px / lg`):** Persistent collapsible Sidebar (`256px` expanded / `64px` icon rail) + Topbar (`56px`) + fluid `max-w-[1440px]` workspace canvas.
- **Tablet & Mobile (`< 1024px`):**
  - Slide-over Sidebar drawer with backdrop dismiss & `Esc` support.
  - Persistent bottom thumb-bar ([`MobileBottomNav.tsx`](../src/components/layout/MobileBottomNav.tsx)) exposing `Today`, `Board`, central Terracotta `Create`, `Calendar`, and `More` with safe-area padding (`env(safe-area-inset-bottom)`).
  - Modals and Task Detail drawer adapt into bottom sheets (`rounded-t-2xl sm:rounded-2xl`), and `ToastStack` automatically shifts above the bottom bar (`bottom-20 lg:bottom-4`).

---

## 7. Brand & Visual Assets

- **Mark:** Flat geometric two-bar drafting mark ([`FlowBoardMark.tsx`](../src/components/common/FlowBoardMark.tsx)) with zero gradients or drop shadows.
- **Auth Hero Illustration:** Bespoke architectural drafting SVG ([`public/assets/drafting-studio-hero.svg`](../public/assets/drafting-studio-hero.svg)) paired with the split sign-in screen.
