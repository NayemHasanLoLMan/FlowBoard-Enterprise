# FlowBoard Design & Motion System ("Obsidian Precision")

FlowBoard uses the **Obsidian Precision** design system — a dark-first, commercial-grade workspace inspired by Linear, Plane, and Height that keeps all 14 enterprise delivery modules calm, fast, and visually cohesive across all 22 screens.

---

## 1. Visual Identity & Color Tokens

All tokens live in [`src/index.css`](../src/index.css) with dark mode enabled by default (`<html class="dark">` + persistent `fb_theme_v2` toggle).

### Neutral Obsidian Ramp
- **Dark Canvas:** `#0A0B0E` (`slate-950`)
- **Dark Sidebar Rail:** `#0D0E12`
- **Dark Raised Surface (Cards / Topbar):** `#12141A` (`slate-900`)
- **Dark Interactive Surface:** `#1C1F27` (`slate-800`)
- **Dark Hairline Border:** `#1C1F27` / `rgba(255,255,255,0.08)`
- **Light Canvas / Surface:** `#FAFAFA` (`slate-50`) / `#FFFFFF`

### Signal & Semantic Accents
- **Electric Cobalt (Primary Action / Focus / Active Rail):** `#2563EB` (`indigo-600`), `#3B82F6` (`indigo-500`), `#60A5FA` (`indigo-400`).
- **Semantic Status Colors:** Emerald (`#10B981`), Amber (`#F59E0B`), Rose (`#F43F5E`).
- **Zero Legacy Jira Tokens:** All 215 legacy `#DCDFE4`, `#38414A`, `#0C66E4`, `#0055CC`, and `rounded-[4px]` styles have been purged across every project module and drawer.

---

## 2. Typography & Visual Hierarchy

Loaded in [`index.html`](../index.html):
- **Display Headings (`Plus Jakarta Sans`):** `24–26px` (`PageHeader`), `46px` (Sign-In hero), weight `600`, tight `-0.025em` tracking.
- **Interface & Body (`Geist`):** `15px` topbar titles, `14px` section headings, `13px` sidebar/card rows, `12px` controls.
- **Metrics & Ledger Stamps (`Geist Mono` + `tabular-nums`):** Issue keys (`FB-14`), points, burn rates, CPI/SPI, dates, and keyboard keycaps.

---

## 3. Shared Commercial Primitives (`src/components/common/UIPrimitives.tsx`)

- **`PageHeader`:** Consistent architectural header applied across all workspace views and project tabs.
- **`SegmentedControl`:** Real animated sliding pill (`translateX` glide) used on Auth mode, Sign-In showcase, Board (`Kanban | List`), Calendar (`Month | Week`), My Work (`This week | Last week | All`), Docs (`Wiki | File vault`), Reports (`Velocity | Sprint | Flow`), and Releases.
- **`EmptyState`:** Custom architectural SVG spot illustrations (`tasks`, `sprints`, `meetings`, `docs`, `reports`, `calendar`, `general`) on `.fb-dot-grid` panels with clear CTAs.
- **`ViewSkeleton` & `WorkspaceSkeleton`:** Zero-CLS shimmer skeletons for cold boot and lazy-loaded tab chunks.

---

## 4. Motion, Transformations & Anti-Overwhelm Flow

All animations are pure CSS, GPU-composited (`transform`, `opacity`), and gated behind `@media (prefers-reduced-motion: no-preference)`:
- **Smooth CSS-Grid Accordions (`.fb-collapse`):** `grid-template-rows: 0fr → 1fr` height transitions on Sidebar groups (`Planning`, `Delivery`, `Knowledge & operations`) and the Board's collapsible `Filters` shelf.
- **Right-Docked Slide-Over Inspector (`TaskDetailDrawer.tsx`):** Slides smoothly from the right edge (`fb-slide-over`) with an **Expand / Dock** button to toggle centered full-width inspection without losing board context.
- **Interactive Sign-In Showcase (`AuthScreen.tsx`):** Pairs the bespoke dark studio photograph ([`public/assets/obsidian-hero.jpg`](../public/assets/obsidian-hero.jpg)) with a live interactive `Board | Timeline | Metrics` preview and morphing `Loader2` submit button.
- **Code-Splitting & Hover Preloading (`App.tsx`):** Heavy tabs and the Task Inspector are split via `React.lazy` + `<Suspense fallback={<ViewSkeleton />}>` and preloaded on sidebar hover/focus (`react-best-practices`).
- **Mobile & Tablet Navigation (`MobileBottomNav.tsx`):** Persistent `< lg` bottom bar with safe-area padding, bottom-sheet modal rounding, and elevated toast positioning.
