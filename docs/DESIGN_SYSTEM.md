# FlowBoard Enterprise — Design System (Warm Drafting Studio)

This is the single canonical visual specification for FlowBoard Enterprise v5.0, matching the shipped tokens in [src/index.css](../src/index.css) and [index.html](../index.html).

---

## 1. Visual Identity: Warm Drafting Studio (Terracotta Ink)

FlowBoard is positioned as a **precision delivery and governance workspace for client-facing engineering teams**. Its aesthetic pairs calm architectural graphite surfaces with a warm terracotta ink accent and tactile frosted-glass depth:

| Token | Dark Mode (Default) | Light Mode | Usage |
| :--- | :--- | :--- | :--- |
| Canvas | `#111110` | `#F9F8F6` | Primary application background |
| Elevated surface | `#181716` | `#FFFFFF` | Cards, panels, modals, slide-over drawer |
| Recessed / toolbar | `#22211F` | `#F1EFEA` | Sub-surfaces, inputs, hover states |
| Primary ink | `#EFEBE4` | `#1C1B19` | Primary headings and body copy |
| Secondary ink | `#ABA69C` | `#57534E` | Descriptions, metadata, timestamps |
| Terracotta Ink accent | `#C85225` / `#DD774D` | `#C85225` | Primary actions, active rail indicator, spotlight halo |
| Semantic status | Emerald `#10B981` / Amber `#F59E0B` / Rose `#F43F5E` | Same | Health, SLA, WIP alerts, budget variance |

> **Implementation note:** Tailwind's `indigo-*` utility scale is aliased in `src/index.css` to the Terracotta Ink ramp (`#C85225`) so existing component utilities remain consistent across dark and light themes without duplicating utility classes.

---

## 2. Typography & Minimum Readability Floor

- **Display headings:** `Newsreader` (optical editorial serif for page headers and hero headlines)
- **UI & body copy:** `Geist` (`13px–14px` base density)
- **Tabular numbers, issue keys & timestamps:** `Geist Mono` (`tabular-nums`)
- **Minimum font size:** **`12px` (`text-xs`)** across all badges, captions, timestamps, and metadata (zero `9px–11px` micro-text).

---

## 3. Depth, Lighting & Motion System (`src/index.css`)

- **Frosted Glass (`.fb-glass`, `.fb-glass-sidebar`):** `backdrop-filter: blur(20px) saturate(140%)` on topbar, sidebar, popovers, drawers, and cards.
- **60fps Cursor Spotlight (`.fb-spotlight`):** Global `requestAnimationFrame` pointer tracker sets `--mx`/`--my` CSS variables for a subtle radial terracotta highlight on interactive cards.
- **Simplistic Tactile Buttons (`.fb-btn-primary`, `.fb-btn-glass`):** Generous `40px–48px` hit targets with crisp borders and active spring compression.
- **Smooth Transitions & Reduced Motion:** `.fb-view-enter` blur-reveal on navigation, `.fb-drawer-enter` slide-over for `TaskDetailDrawer`, `.fb-collapse` CSS-grid accordions, and full `@media (prefers-reduced-motion: reduce)` support.

---

## 4. Daily-Driver Ergonomics

- **Role-Aware Sidebar Defaults:** `Developer` opens `Planning` + `Delivery` by default; `Client Viewer` opens `Planning` only, keeping module density focused.
- **Keyboard-First Navigation:** `⌘K` / `Ctrl+K` Command Palette, `?` Shortcuts Cheat Sheet, `C` Create Task, `Esc` Close, and `G`-chord jumps (`G T` Today, `G B` Board, `G S` Backlog/Sprints, `G C` Calendar, `G P` Portfolio, `G M` My Work).
- **Undo Toasts:** Moving or deleting tasks offers a 6.5-second one-click **Undo** action right in the toast bar.
- **Responsive & Installable PWA:** Mobile bottom navigation (`< lg`), `useFocusTrap` on every modal/drawer, and `public/manifest.webmanifest`.
