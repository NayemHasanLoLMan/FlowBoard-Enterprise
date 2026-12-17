import { useState } from 'react';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  GitBranch,
  Globe,
  Kanban,
  KeyRound,
  Layers,
  Lock,
  Moon,
  Rocket,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Users,
} from 'lucide-react';
import type { DemoUserPreview } from '../../services/api';
import type { ThemeMode } from '../../types';
import { useLocale } from '../../utils/i18n';
import { FlowBoardMark } from '../common/FlowBoardMark';

type ShowcaseTab = 'board' | 'gate' | 'portal' | 'copilot';
type RoleShowcaseTab = 'engineering' | 'delivery' | 'clients' | 'security';

interface ProductOverviewPageProps {
  theme: ThemeMode;
  onToggleTheme: () => void | Promise<void>;
  allowDemoLogin: boolean;
  allowPublicRegistration: boolean;
  demoUsers: DemoUserPreview[];
  onDemoLogin: (userId: string) => Promise<void> | Promise<boolean>;
  onOpenAuth: (mode: 'login' | 'register' | 'invite') => void;
}

const SHOWCASE_TABS: Array<{ id: ShowcaseTab; label: string; icon: typeof Kanban }> = [
  { id: 'board', label: 'Board & sprints', icon: Kanban },
  { id: 'gate', label: 'Release gate', icon: ShieldCheck },
  { id: 'portal', label: 'Client portal', icon: Globe },
  { id: 'copilot', label: 'Copilot & MCP', icon: Sparkles },
];

const ROLE_TABS: Array<{
  id: RoleShowcaseTab;
  label: string;
  headline: string;
  description: string;
  bullets: string[];
  stamp: string;
  accessSummary: Array<{ label: string; state: 'Full' | 'Scoped' | 'Masked' }>;
}> = [
  {
    id: 'engineering',
    label: 'Engineering',
    headline: 'Focus on shipping without status meetings',
    description:
      'Keyboard-first boards, JQL filters, GitHub/GitLab webhook sync, and a built-in MCP server so your coding agents can read specs, update tasks, and inspect release gates directly from your IDE.',
    bullets: [
      'Connect Cursor, Claude, or VS Code to POST /api/v1/mcp using scoped Personal API Tokens',
      'Signed GitHub and GitLab webhooks link PRs to task keys and compute real DORA metrics',
      'Server-enforced workflow guardrails check open blockers, subtasks, and merged PRs',
    ],
    stamp: 'ROLE · DEVELOPER',
    accessSummary: [
      { label: 'Board, sprints, JQL, templates & recurring tasks', state: 'Full' },
      { label: 'MCP server & Personal API Tokens (fb_pat_...)', state: 'Full' },
      { label: 'Project budgets, hourly rates & EVM spend', state: 'Masked' },
    ],
  },
  {
    id: 'delivery',
    label: 'Project delivery',
    headline: 'Trace every requirement from spec to release',
    description:
      'Replace fragmented spreadsheets with one traceable delivery spine: quarterly OKRs, approved requirements with acceptance checklists, change-request blast radius, and automated release readiness.',
    bullets: [
      'Run transitive Change-Request impact analysis across downstream dependencies and active sprints',
      'Track earned value (CPI, SPI, EAC), PTO-adjusted utilization, and two-step expense approvals',
      'Export audit-ready HTML and JSON compliance packs with one click',
    ],
    stamp: 'ROLE · PROJECT MANAGER',
    accessSummary: [
      { label: 'Requirements, Change Requests & Release Gates', state: 'Full' },
      { label: 'EVM financials, utilization & expense approvals', state: 'Full' },
      { label: 'Workspace user directory & RBAC policies', state: 'Scoped' },
    ],
  },
  {
    id: 'clients',
    label: 'Client stakeholders',
    headline: 'Share live progress without leaking internals',
    description:
      'Publish a branded, revocable Client Portal link for each engagement or invite stakeholders as Client Viewers. Clients see milestones, deliverables, and releases while budgets and code stay strictly private.',
    bullets: [
      'Zero-leak public portal URLs with instant token rotation and optional expiry',
      'Structured external Intake Forms route client requests into your team triage queue',
      'Formal deliverable sign-off trail and print-ready executive status reports',
    ],
    stamp: 'PORTAL · ZERO-LEAK',
    accessSummary: [
      { label: 'Milestones, deliverables, releases & roadmap', state: 'Scoped' },
      { label: 'Rate-limited stakeholder Intake Form', state: 'Full' },
      { label: 'Internal comments, budgets, rates & repository', state: 'Masked' },
    ],
  },
  {
    id: 'security',
    label: 'Security & admin',
    headline: 'Multi-tenant isolation enforced on the server',
    description:
      'Every permission boundary is enforced server-side in Express and Neon PostgreSQL, never just hidden in the UI. Protect every account with TOTP 2FA and inspect organization telemetry from one console.',
    bullets: [
      'RFC 6238 TOTP two-factor authentication with 8 single-use hashed recovery codes',
      'Strict script-src CSP, CSRF/CSWSH origin guards, DB-backed rate limits, and scrypt sessions',
      'Platform Super Admin console for multi-tenant accounts, active sessions, and storage audits',
    ],
    stamp: 'ROLE · ADMIN',
    accessSummary: [
      { label: 'Tenant isolation, RBAC roles & invite links', state: 'Full' },
      { label: 'TOTP 2FA, session revocation & PAT management', state: 'Full' },
      { label: 'Immutable UTC audit log & compliance exports', state: 'Full' },
    ],
  },
];

export function ProductOverviewPage({
  theme,
  onToggleTheme,
  allowDemoLogin,
  allowPublicRegistration,
  demoUsers,
  onDemoLogin,
  onOpenAuth,
}: ProductOverviewPageProps) {
  const { locale, setLocale } = useLocale();
  const [showcase, setShowcase] = useState<ShowcaseTab>('board');
  const [roleTab, setRoleTab] = useState<RoleShowcaseTab>('engineering');
  const [demoLoading, setDemoLoading] = useState(false);

  const activeRole = ROLE_TABS.find((r) => r.id === roleTab) || ROLE_TABS[0];

  const handleQuickDemo = async () => {
    const first = demoUsers[0];
    if (!first || demoLoading) return;
    setDemoLoading(true);
    try {
      await onDemoLogin(first.id);
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f9f8f6] dark:bg-[#141413] text-[#191817] dark:text-[#efebe4] font-sans selection:bg-indigo-500/20">
      {/* Quiet Editorial Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] bg-[#f9f8f6]/90 dark:bg-[#141413]/90 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <a href="#top" className="flex items-center gap-2.5 shrink-0">
            <FlowBoardMark size={28} />
            <span className="text-[15px] font-medium tracking-[-0.01em]">FlowBoard</span>
          </a>

          <nav aria-label="Product sections" className="hidden md:flex items-center gap-7 text-sm text-[#59554e] dark:text-[#b5b0a6]">
            <a href="#product" className="hover:text-[#191817] dark:hover:text-[#efebe4] transition-colors">
              Product
            </a>
            <a href="#platform" className="hover:text-[#191817] dark:hover:text-[#efebe4] transition-colors">
              Platform
            </a>
            <a href="#teams" className="hover:text-[#191817] dark:hover:text-[#efebe4] transition-colors">
              Teams
            </a>
            <a href="#security" className="hover:text-[#191817] dark:hover:text-[#efebe4] transition-colors">
              Security
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setLocale(locale === 'en' ? 'bn' : 'en')}
              aria-label="Toggle language"
              className="h-9 px-2.5 rounded-lg text-xs font-mono text-[#59554e] dark:text-[#b5b0a6] hover:bg-[#191817]/[0.05] dark:hover:bg-[#efebe4]/[0.06] transition-colors"
            >
              {locale === 'en' ? 'বাং' : 'EN'}
            </button>
            <button
              type="button"
              onClick={() => void onToggleTheme()}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center text-[#59554e] dark:text-[#b5b0a6] hover:bg-[#191817]/[0.05] dark:hover:bg-[#efebe4]/[0.06] transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" strokeWidth={1.5} /> : <Moon className="w-4 h-4" strokeWidth={1.5} />}
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="h-9 px-3 rounded-lg text-sm font-medium text-[#191817] dark:text-[#efebe4] hover:bg-[#191817]/[0.05] dark:hover:bg-[#efebe4]/[0.06] transition-colors"
            >
              Sign in
            </button>
            {allowPublicRegistration && (
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="h-9 px-4 rounded-lg bg-[#191817] dark:bg-[#efebe4] text-[#f9f8f6] dark:text-[#141413] text-sm font-medium hover:opacity-90 transition-opacity inline-flex items-center gap-1.5"
              >
                Start workspace
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Section — Claude Editorial Cadence */}
        <section className="max-w-[1200px] mx-auto px-6 pt-16 sm:pt-24 pb-16">
          <div className="max-w-3xl mx-auto text-center space-y-6 fb-enter">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#191817]/[0.1] dark:border-[#efebe4]/[0.12] bg-white/70 dark:bg-[#191817] text-xs font-mono text-[#59554e] dark:text-[#b5b0a6]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#b9461a] dark:bg-[#e2845d]" aria-hidden="true" />
              FlowBoard Enterprise v5.0 · Delivery &amp; Governance
            </div>

            <h1 className="font-display font-normal text-4xl sm:text-6xl lg:text-[64px] leading-[1.06] tracking-[-0.025em] text-[#191817] dark:text-[#efebe4]">
              Your delivery workspace for ambitious engineering teams
            </h1>

            <p className="text-base sm:text-lg text-[#59554e] dark:text-[#b5b0a6] max-w-2xl mx-auto leading-relaxed">
              Plan sprints, trace requirements to release gates, collaborate with clients through zero-leak portals, and connect AI coding agents over RBAC-enforced MCP — all in one multi-tenant workspace.
            </p>

            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth(allowPublicRegistration ? 'register' : 'login')}
                className="h-11 px-6 rounded-xl bg-[#b9461a] hover:bg-[#a53c14] text-white text-sm font-medium transition-colors inline-flex items-center gap-2"
              >
                {allowPublicRegistration ? 'Create free workspace' : 'Sign in to workspace'}
                <ArrowRight className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="h-11 px-5 rounded-xl border border-[#191817]/[0.14] dark:border-[#efebe4]/[0.16] bg-white dark:bg-[#191817] hover:bg-[#f2f0ec] dark:hover:bg-[#22211f] text-sm font-medium transition-colors"
              >
                Sign in
              </button>
              {allowDemoLogin && demoUsers.length > 0 && (
                <button
                  type="button"
                  disabled={demoLoading}
                  onClick={() => void handleQuickDemo()}
                  className="h-11 px-4 rounded-xl text-sm font-medium text-[#b9461a] dark:text-[#e2845d] hover:underline disabled:opacity-50"
                >
                  {demoLoading ? 'Opening demo...' : 'Try live demo'}
                </button>
              )}
            </div>
          </div>

          {/* Interactive Live Product Preview Window */}
          <div id="product" className="mt-14 sm:mt-16 rounded-2xl border border-[#191817]/[0.1] dark:border-[#efebe4]/[0.1] bg-white dark:bg-[#181716] shadow-[0_24px_60px_rgba(25,24,23,0.08)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.45)] overflow-hidden">
            {/* Window Header + Switcher */}
            <div className="px-5 py-3.5 border-b border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] bg-[#f2f0ec]/70 dark:bg-[#1e1d1b] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-mono text-[#69645c] dark:text-[#989389]">
                <span className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141413] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.1] text-[#191817] dark:text-[#efebe4] font-semibold">
                  FLW
                </span>
                <span>Core Platform Migration · Sprint 14</span>
              </div>
              <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Interactive product preview">
                {SHOWCASE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = showcase === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setShowcase(tab.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#141413] text-[#191817] dark:text-[#efebe4] border border-[#191817]/[0.1] dark:border-[#efebe4]/[0.12]'
                          : 'text-[#59554e] dark:text-[#b5b0a6] hover:text-[#191817] dark:hover:text-[#efebe4]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Canvas Body */}
            <div className="p-6 sm:p-8 min-h-[340px]">
              {showcase === 'board' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-medium text-[#191817] dark:text-[#efebe4]">Active sprint: 24 / 29 pts</span>
                      <span className="font-mono text-[#69645c] dark:text-[#989389]">Avg cycle time 2.8d</span>
                      <span className="font-mono text-[#1f7a4d] dark:text-emerald-400">Strict WIP enabled</span>
                    </div>
                    <span className="font-mono text-[#69645c] dark:text-[#989389]">
                      JQL: sprint = active AND priority &gt;= high
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                      {
                        col: 'To do',
                        count: 2,
                        items: [
                          { key: 'FLW-118', title: 'Export SOC-2 evidence bundle as signed HTML', pts: 5, tag: 'Compliance', prio: 'High' },
                          { key: 'FLW-121', title: 'Weekly Neon PITR restore drill (recurring)', pts: 2, tag: 'Recurring', prio: 'Medium' },
                        ],
                      },
                      {
                        col: 'In progress',
                        count: 2,
                        wip: '2 / 3 WIP',
                        items: [
                          { key: 'FLW-104', title: 'Enforce release-readiness gate on v2.4.0 ship', pts: 5, tag: 'REQ-04', prio: 'Urgent' },
                          { key: 'FLW-112', title: 'Connect GitHub check_run webhook signature check', pts: 3, tag: 'PR #48', prio: 'High' },
                        ],
                      },
                      {
                        col: 'Done',
                        count: 2,
                        items: [
                          { key: 'FLW-098', title: 'Ship TOTP 2FA enrollment and recovery codes', pts: 5, tag: 'Security', prio: 'High' },
                          { key: 'FLW-101', title: 'Mask developer and viewer budget fields server-side', pts: 3, tag: 'RBAC', prio: 'Urgent' },
                        ],
                      },
                    ].map((lane) => (
                      <div key={lane.col} className="rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07] p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#191817] dark:text-[#efebe4]">{lane.col}</span>
                          <span className="font-mono text-[#69645c] dark:text-[#989389]">{lane.wip || `${lane.count} items`}</span>
                        </div>
                        {lane.items.map((item) => (
                          <div key={item.key} className="p-3 rounded-lg bg-white dark:bg-[#1c1b19] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-2">
                            <div className="flex items-center justify-between text-xs font-mono text-[#69645c] dark:text-[#989389]">
                              <span>{item.key}</span>
                              <span>{item.pts}pt</span>
                            </div>
                            <div className="text-[13px] font-medium text-[#191817] dark:text-[#efebe4] leading-snug">
                              {item.title}
                            </div>
                            <div className="flex items-center justify-between text-xs">
                              <span className="px-2 py-0.5 rounded bg-[#f2f0ec] dark:bg-[#262523] text-[#59554e] dark:text-[#b5b0a6] font-mono">
                                {item.tag}
                              </span>
                              <span className={item.prio === 'Urgent' ? 'text-[#b9461a] dark:text-[#e2845d] font-medium' : 'text-[#69645c] dark:text-[#989389]'}>
                                {item.prio}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showcase === 'gate' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-7 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-xs font-mono text-[#b9461a] dark:text-[#e2845d]">RELEASE v2.4.0</div>
                        <h3 className="text-base font-medium mt-0.5">Automated Release-Readiness Gate</h3>
                      </div>
                      <span className="font-mono text-sm font-medium px-2.5 py-1 rounded-lg bg-emerald-500/12 text-[#1f7a4d] dark:text-emerald-300 tabular-nums">
                        100% ready
                      </span>
                    </div>
                    <div className="space-y-2 text-xs">
                      {[
                        { label: 'Scoped issues completed', detail: '14 of 14 fix-version issues in Done' },
                        { label: 'Zero open blockers & critical security risks', detail: 'All RAID items resolved or mitigated' },
                        { label: 'Requirements approved & acceptance criteria verified', detail: '6/6 linked REQ specs verified' },
                        { label: 'Deliverables formally approved', detail: 'Client sign-off recorded in audit trail' },
                        { label: 'Linked PRs merged & CI passing', detail: 'PR #48, #51 merged · Vercel CI green' },
                      ].map((chk) => (
                        <div key={chk.label} className="p-3 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07] flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-[#1f7a4d] dark:text-emerald-400 shrink-0 mt-0.5" strokeWidth={1.6} />
                          <div>
                            <div className="font-medium text-[#191817] dark:text-[#efebe4]">{chk.label}</div>
                            <div className="text-[#69645c] dark:text-[#989389] mt-0.5">{chk.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="lg:col-span-5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] p-5 space-y-4 text-xs">
                    <div className="font-mono text-[#69645c] dark:text-[#989389]">TRACEABILITY CHAIN</div>
                    <div className="space-y-3">
                      <div className="p-3 rounded-lg bg-white dark:bg-[#1c1b19] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08]">
                        <div className="font-mono text-[#b9461a] dark:text-[#e2845d]">REQ-04 · Approved</div>
                        <div className="font-medium mt-1">Export audit-ready compliance pack per release</div>
                        <div className="text-[#69645c] dark:text-[#989389] mt-1">4/4 acceptance criteria verified</div>
                      </div>
                      <div className="p-3 rounded-lg bg-white dark:bg-[#1c1b19] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08]">
                        <div className="font-mono text-[#69645c] dark:text-[#989389]">CR-02 · Blast Radius Preview</div>
                        <div className="font-medium mt-1">2 direct tasks · 1 downstream dependency · +12h</div>
                        <div className="text-[#69645c] dark:text-[#989389] mt-1">Financial delta masked for non-budget roles</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showcase === 'portal' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
                  <div className="lg:col-span-7 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08]">
                      <div>
                        <div className="font-mono text-[#69645c] dark:text-[#989389]">/?portal=fb_portal_7kQ9...</div>
                        <h3 className="text-base font-medium mt-0.5">Acme Cloud Migration — Stakeholder Portal</h3>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/12 text-[#1f7a4d] dark:text-emerald-300 font-medium">
                        On track · 78%
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07]">
                        <div className="text-[#69645c] dark:text-[#989389]">Milestone sign-offs</div>
                        <div className="text-lg font-mono font-medium mt-1 tabular-nums">4 / 5 complete</div>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07]">
                        <div className="text-[#69645c] dark:text-[#989389]">Next release target</div>
                        <div className="text-lg font-mono font-medium mt-1 tabular-nums">v2.4.0 · Jan 15</div>
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07] flex items-center justify-between gap-3">
                      <span className="text-[#59554e] dark:text-[#b5b0a6]">
                        Strict zero-leak projection: internal comments, budgets, hourly rates, and GitHub PRs are never included in portal responses.
                      </span>
                      <Lock className="w-4 h-4 text-[#b9461a] dark:text-[#e2845d] shrink-0" strokeWidth={1.5} />
                    </div>
                  </div>
                  <div className="lg:col-span-5 p-5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-3">
                    <div className="font-medium text-sm">Client Intake Triage</div>
                    <div className="p-3 rounded-lg bg-white dark:bg-[#1c1b19] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[#b9461a] dark:text-[#e2845d]">IN-14 · Feature</span>
                        <span className="text-[#69645c] dark:text-[#989389]">High urgency</span>
                      </div>
                      <div className="font-medium text-[#191817] dark:text-[#efebe4]">Add quarterly PDF summary export for board deck</div>
                      <div className="text-[#69645c] dark:text-[#989389]">From Jordan Blake (Client) → 1-click Accept to Board</div>
                    </div>
                  </div>
                </div>
              )}

              {showcase === 'copilot' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
                  <div className="lg:col-span-6 p-5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-sm">AI Delivery Copilot</span>
                      <span className="font-mono text-[#b9461a] dark:text-[#e2845d]">RBAC-scoped</span>
                    </div>
                    <p className="text-[#59554e] dark:text-[#b5b0a6] leading-relaxed">
                      Exec Brief · Sprint 14 is at 83% point completion with 1 dependency blocker (FLW-104). Release v2.4.0 passes 4 of 5 gate checks; merging PR #48 unblocks ship.
                    </p>
                    <div className="pt-1 flex items-center gap-2 text-[#69645c] dark:text-[#989389]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#1f7a4d] dark:text-emerald-400" />
                      <span>Human-in-the-loop: proposals never mutate board state until approved.</span>
                    </div>
                  </div>
                  <div className="lg:col-span-6 p-5 rounded-xl bg-[#191817] text-[#efebe4] font-mono text-xs space-y-2.5 overflow-x-auto">
                    <div className="text-[#989389]"># Streamable HTTP MCP Server</div>
                    <div className="text-[#e2845d]">POST /api/v1/mcp</div>
                    <div className="text-[#b5b0a6]">Authorization: Bearer fb_pat_9xK2...</div>
                    <pre className="text-[11px] leading-relaxed text-[#efebe4]/90 pt-1">
{`{
  "jsonrpc": "2.0",
  "method": "tools/call",
  "params": {
    "name": "get_release_readiness",
    "arguments": { "projectId": "FLW" }
  }
}`}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Product Ecosystem Grid — 4 Core Pillars */}
        <section id="platform" className="border-t border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] py-20 sm:py-24">
          <div className="max-w-[1200px] mx-auto px-6 space-y-12">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono text-[#b9461a] dark:text-[#e2845d]">Platform architecture</div>
              <h2 className="font-display font-normal text-3xl sm:text-4xl tracking-[-0.02em] leading-[1.12]">
                Four connected modules, one source of delivery truth
              </h2>
              <p className="text-sm sm:text-base text-[#59554e] dark:text-[#b5b0a6] leading-relaxed">
                Every task, specification, budget line, and client deliverable lives on the same schema — no paid plugins or fragile two-way sync scripts required.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {[
                {
                  icon: Layers,
                  title: 'Agile Planning & OKRs',
                  body: 'Kanban boards with strict WIP limits, JQL search, historical sprint burndown, Critical-Path Gantt timelines, recurring tasks, reusable templates, and quarterly OKRs rolled up to Portfolio.',
                  meta: 'Board · Sprints · Timeline · OKRs',
                },
                {
                  icon: ClipboardCheck,
                  title: 'Traceability & Release Gates',
                  body: 'Formal Requirements Register with acceptance criteria checklists, transitive Change-Request blast-radius previews, server-enforced transition guardrails, and automated 5-check Release Gates.',
                  meta: 'REQ-XX · CR Impact · Compliance Packs',
                },
                {
                  icon: Globe,
                  title: 'Client Portals & Migration',
                  body: 'Zero-leak branded stakeholder links with instant token rotation, external Intake Forms feeding a 1-click triage queue, deliverable approvals, and Jira CSV, Trello JSON, and GitHub Issues importers.',
                  meta: 'Portals · Intake Triage · 3 Importers',
                },
                {
                  icon: Bot,
                  title: 'AI Delivery Copilot & MCP',
                  body: 'RBAC-enforced Delivery Copilot for executive briefs, sprint plans, meeting action extraction, and acceptance criteria — alongside a Streamable HTTP MCP server for AI coding agents.',
                  meta: 'Gemini + Local Engine · POST /api/v1/mcp',
                },
              ].map((card) => {
                const Icon = card.icon;
                return (
                  <div
                    key={card.title}
                    className="p-7 rounded-2xl bg-white dark:bg-[#181716] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] flex flex-col justify-between gap-6"
                  >
                    <div className="space-y-3">
                      <div className="w-9 h-9 rounded-lg bg-[#f2f0ec] dark:bg-[#22211f] inline-flex items-center justify-center text-[#191817] dark:text-[#efebe4]">
                        <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-medium text-[#191817] dark:text-[#efebe4]">{card.title}</h3>
                      <p className="text-sm text-[#59554e] dark:text-[#b5b0a6] leading-relaxed">{card.body}</p>
                    </div>
                    <div className="pt-4 border-t border-[#191817]/[0.06] dark:border-[#efebe4]/[0.07] font-mono text-xs text-[#69645c] dark:text-[#989389]">
                      {card.meta}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive Role & Workflow Explorer (Claude-style Team Breakdown) */}
        <section id="teams" className="border-t border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] bg-[#f2f0ec]/60 dark:bg-[#191817]/60 py-20 sm:py-24">
          <div className="max-w-[1200px] mx-auto px-6 space-y-10">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="max-w-xl space-y-3">
                <div className="text-xs font-mono text-[#b9461a] dark:text-[#e2845d]">Built for every role</div>
                <h2 className="font-display font-normal text-3xl sm:text-4xl tracking-[-0.02em] leading-[1.12]">
                  The right view and boundary for every person on the project
                </h2>
              </div>
              <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Workspace roles">
                {ROLE_TABS.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    role="tab"
                    aria-selected={roleTab === rt.id}
                    onClick={() => setRoleTab(rt.id)}
                    className={`h-9 px-3.5 rounded-lg text-xs font-medium border transition-colors ${
                      roleTab === rt.id
                        ? 'bg-[#191817] dark:bg-[#efebe4] text-[#f9f8f6] dark:text-[#141413] border-transparent'
                        : 'bg-white dark:bg-[#181716] border-[#191817]/[0.1] dark:border-[#efebe4]/[0.1] text-[#59554e] dark:text-[#b5b0a6] hover:text-[#191817] dark:hover:text-[#efebe4]'
                    }`}
                  >
                    {rt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 p-7 sm:p-8 rounded-2xl bg-white dark:bg-[#181716] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-5">
                <div className="font-mono text-xs text-[#b9461a] dark:text-[#e2845d]">{activeRole.stamp}</div>
                <h3 className="font-display font-normal text-2xl sm:text-3xl tracking-[-0.015em] leading-snug">
                  {activeRole.headline}
                </h3>
                <p className="text-sm text-[#59554e] dark:text-[#b5b0a6] leading-relaxed">{activeRole.description}</p>
                <ul className="space-y-2.5 pt-1 text-sm text-[#191817] dark:text-[#efebe4]">
                  {activeRole.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-[#b9461a] dark:text-[#e2845d] shrink-0 mt-0.5" strokeWidth={1.6} />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-5 p-7 rounded-2xl bg-white dark:bg-[#181716] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs font-mono text-[#69645c] dark:text-[#989389]">
                    <span>SERVER-ENFORCED ACCESS</span>
                    <span>RBAC MATRIX</span>
                  </div>
                  <div className="space-y-2.5">
                    {activeRole.accessSummary.map((row) => (
                      <div
                        key={row.label}
                        className="p-3.5 rounded-xl bg-[#f9f8f6] dark:bg-[#141413] border border-[#191817]/[0.07] dark:border-[#efebe4]/[0.07] flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-[#191817] dark:text-[#efebe4]">{row.label}</span>
                        <span
                          className={`font-mono font-medium px-2 py-0.5 rounded shrink-0 ${
                            row.state === 'Full'
                              ? 'bg-emerald-500/12 text-[#1f7a4d] dark:text-emerald-300'
                              : row.state === 'Scoped'
                                ? 'bg-amber-500/12 text-[#9a5d0b] dark:text-amber-300'
                                : 'bg-[#191817]/[0.08] dark:bg-[#efebe4]/[0.1] text-[#59554e] dark:text-[#b5b0a6]'
                          }`}
                        >
                          {row.state}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="text-xs text-[#69645c] dark:text-[#989389] leading-relaxed">
                  Every API route, MCP tool, compliance export, and Copilot prompt enforces these boundaries server-side.
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Enterprise Security & Trust Architecture */}
        <section id="security" className="border-t border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] py-20 sm:py-24">
          <div className="max-w-[1200px] mx-auto px-6 space-y-12">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-mono text-[#b9461a] dark:text-[#e2845d]">Security &amp; trust</div>
              <h2 className="font-display font-normal text-3xl sm:text-4xl tracking-[-0.02em] leading-[1.12]">
                Engineered for client confidentiality from day one
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  icon: KeyRound,
                  title: 'TOTP 2FA & Scrypt',
                  desc: 'RFC 6238 two-factor authentication, 8 single-use recovery codes, HTTP-only sessions, and SHA-256 hashed API tokens.',
                },
                {
                  icon: ShieldCheck,
                  title: 'OWASP Hardened',
                  desc: 'Strict script-src CSP, CSRF and WebSocket origin verification, DB-backed rate limits, and magic-byte file checks.',
                },
                {
                  icon: FileCheck2,
                  title: 'Compliance Exports',
                  desc: 'Server-generated HTML and JSON dossiers bundling traceability, release gates, RAID register, and scoped audit trails.',
                },
                {
                  icon: Terminal,
                  title: 'Cloud-Native Stack',
                  desc: 'Multi-tenant Neon Serverless PostgreSQL, Vercel Private Blob document vault, and offline-safe static PWA shell.',
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="p-6 rounded-2xl bg-white dark:bg-[#181716] border border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] space-y-3"
                  >
                    <Icon className="w-[18px] h-[18px] text-[#59554e] dark:text-[#b5b0a6]" strokeWidth={1.5} aria-hidden="true" />
                    <h3 className="text-sm font-medium text-[#191817] dark:text-[#efebe4]">{item.title}</h3>
                    <p className="text-xs text-[#59554e] dark:text-[#b5b0a6] leading-relaxed">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Closing Editorial CTA */}
        <section className="border-t border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] py-20 sm:py-24">
          <div className="max-w-2xl mx-auto px-6 text-center space-y-6">
            <h2 className="font-display font-normal text-3xl sm:text-5xl tracking-[-0.025em] leading-[1.08]">
              Ship on schedule with full traceability
            </h2>
            <p className="text-sm sm:text-base text-[#59554e] dark:text-[#b5b0a6]">
              Create an isolated workspace for your team in seconds, invite teammates with one-click links, or sign in to an existing account.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onOpenAuth(allowPublicRegistration ? 'register' : 'login')}
                className="h-11 px-6 rounded-xl bg-[#b9461a] hover:bg-[#a53c14] text-white text-sm font-medium transition-colors inline-flex items-center gap-2"
              >
                {allowPublicRegistration ? 'Start workspace' : 'Sign in'}
                <ArrowRight className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('invite')}
                className="h-11 px-5 rounded-xl border border-[#191817]/[0.14] dark:border-[#efebe4]/[0.16] bg-white dark:bg-[#191817] hover:bg-[#f2f0ec] dark:hover:bg-[#22211f] text-sm font-medium transition-colors"
              >
                Accept team invite
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#191817]/[0.08] dark:border-[#efebe4]/[0.08] py-8">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#69645c] dark:text-[#989389]">
          <div className="flex items-center gap-2.5">
            <FlowBoardMark size={20} />
            <span className="font-medium text-[#191817] dark:text-[#efebe4]">FlowBoard Enterprise</span>
            <span>·</span>
            <span>Delivery, governance &amp; client portals</span>
          </div>
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-1.5">
              <GitBranch className="w-3.5 h-3.5" strokeWidth={1.5} />
              MCP &amp; Webhooks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Rocket className="w-3.5 h-3.5" strokeWidth={1.5} />
              Release Gates
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
              Multi-Tenant RBAC
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
