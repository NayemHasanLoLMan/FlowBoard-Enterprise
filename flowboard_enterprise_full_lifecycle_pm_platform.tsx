import React, { useState, useEffect, useMemo } from 'react';
import {
  LayoutDashboard, Kanban, List, Calendar, AlertTriangle, FileText, Users,
  DollarSign, Video, GitBranch, Zap, Plus, Search, Sun, Moon, LogOut,
  CheckCircle2, Clock, Play, Pause, Square, Shield, Lock, ChevronLeft,
  ChevronRight, Filter, ArrowUpRight, Trash2, Edit3, MessageSquare,
  GitPullRequest, GitCommit, Rocket, Copy, Check, X, RefreshCw, Activity,
  Briefcase, Layers, Flag, Link2, Sparkles, Sliders, Menu, Eye, AlertCircle,
  CheckSquare, BarChart3, FolderKanban, UserCheck, Building2
} from 'lucide-react';

// ============================================================================
// CONSTANTS & RBAC PERMISSIONS
// ============================================================================
const STORAGE_KEY = 'flowboard_enterprise_v2';

const ROLES = {
  admin: {
    id: 'admin',
    label: 'Workspace Admin',
    badge: 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
    desc: 'Full access to projects, budgets, automations, and RBAC settings.'
  },
  pm: {
    id: 'pm',
    label: 'Project Manager',
    badge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30',
    desc: 'Manage projects, tasks, milestones, budgets, resources, and docs.'
  },
  dev: {
    id: 'dev',
    label: 'Developer / Member',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    desc: 'Drag/edit tasks, log time, report issues, edit docs, and manage PRs.'
  },
  viewer: {
    id: 'viewer',
    label: 'Client / Viewer',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    desc: 'Read-only access to assigned projects & comments. No financial/repo access.'
  }
};

const PRIORITY_META = {
  urgent: { label: 'Urgent', order: 1, badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30', dot: 'bg-rose-500' },
  high:   { label: 'High',   order: 2, badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30', dot: 'bg-amber-500' },
  medium: { label: 'Medium', order: 3, badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30', dot: 'bg-indigo-500' },
  low:    { label: 'Low',    order: 4, badge: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700', dot: 'bg-slate-400' }
};

const HEALTH_META = {
  'on-track': { label: 'On Track', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30' },
  'at-risk':  { label: 'At Risk',  dot: 'bg-amber-500',   badge: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 border-amber-200 dark:border-amber-500/30' },
  'off-track':{ label: 'Off Track',dot: 'bg-rose-500',    badge: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border-rose-200 dark:border-rose-500/30' }
};

function getPermissions(role) {
  return {
    canManageUsers: role === 'admin',
    canViewUsers: role === 'admin' || role === 'pm',
    canCreateProject: role === 'admin' || role === 'pm',
    canDeleteProject: role === 'admin',
    canEditTasks: role !== 'viewer',
    canDragTasks: role !== 'viewer',
    canLogTime: role !== 'viewer',
    canComment: true,
    canEditDocs: role !== 'viewer',
    canManageIssues: role !== 'viewer',
    canViewBudget: role !== 'viewer',
    canApproveBudget: role === 'admin' || role === 'pm',
    canAddExpense: role !== 'viewer',
    canViewRepo: role !== 'viewer',
    canManageRepo: role !== 'viewer',
    canManageAutomations: role === 'admin' || role === 'pm',
    canConvertActionItems: role !== 'viewer',
  };
}

function relDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().split('T')[0];
}

function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[parseInt(parts[1], 10) - 1]} ${parseInt(parts[2], 10)}`;
}

function formatCurrency(num) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(num || 0);
}

// ============================================================================
// INITIAL DEMO DATA
// ============================================================================
function createDefaultColumns(prefix) {
  return [
    { id: `${prefix}-backlog`, name: 'Backlog', color: '#64748b', wipLimit: 0 },
    { id: `${prefix}-todo`, name: 'To Do', color: '#3b82f6', wipLimit: 5 },
    { id: `${prefix}-inprogress`, name: 'In Progress', color: '#6366f1', wipLimit: 3 },
    { id: `${prefix}-inreview`, name: 'In Review', color: '#f59e0b', wipLimit: 2 },
    { id: `${prefix}-done`, name: 'Done', color: '#10b981', wipLimit: 0 },
  ];
}

function getInitialData() {
  return {
    theme: 'light',
    users: [
      { id: 'u1', name: 'Alex Morgan', email: 'alex@flowboard.io', role: 'admin', title: 'VP of Engineering', initials: 'AM', color: 'bg-purple-600', hourlyRate: 165, weeklyCapacity: 40, projectIds: ['p1', 'p2', 'p3'] },
      { id: 'u2', name: 'Sarah Chen', email: 'sarah@flowboard.io', role: 'pm', title: 'Lead Project Manager', initials: 'SC', color: 'bg-indigo-600', hourlyRate: 135, weeklyCapacity: 40, projectIds: ['p1', 'p2', 'p3'] },
      { id: 'u3', name: 'Marcus Vance', email: 'marcus@flowboard.io', role: 'dev', title: 'Staff Software Engineer', initials: 'MV', color: 'bg-emerald-600', hourlyRate: 145, weeklyCapacity: 40, projectIds: ['p1', 'p2', 'p3'] },
      { id: 'u4', name: 'Elena Rostova', email: 'elena@clientcorp.com', role: 'viewer', title: 'Client Stakeholder', initials: 'ER', color: 'bg-amber-600', hourlyRate: 0, weeklyCapacity: 10, projectIds: ['p1', 'p3'] },
      { id: 'u5', name: 'Priya Nair', email: 'priya@flowboard.io', role: 'dev', title: 'Senior Product Designer', initials: 'PN', color: 'bg-rose-600', hourlyRate: 125, weeklyCapacity: 40, projectIds: ['p1', 'p2', 'p3'] },
    ],
    auditLog: [
      { id: 'a1', userId: 'u2', action: 'approved expense', target: 'AWS GPU Cluster ($4,200)', project: 'AI Analytics Engine', time: '14 mins ago' },
      { id: 'a2', userId: 'u3', action: 'merged PR #418', target: 'OAuth2 SAML Token Rotation', project: 'SaaS Platform v2', time: '1 hour ago' },
      { id: 'a3', userId: 'u1', action: 'updated RBAC policy', target: 'Client Viewer restrictions', project: 'Workspace', time: '3 hours ago' },
      { id: 'a4', userId: 'u5', action: 'published doc v2.1', target: 'Design System Tokens', project: 'Mobile App Redesign', time: 'Yesterday' },
    ],
    projects: [
      {
        id: 'p1',
        name: 'SaaS Platform v2',
        key: 'FLW',
        color: '#6366f1',
        health: 'on-track',
        charter: 'Re-architect the core multi-tenant SaaS platform with enterprise SSO, granular RBAC, edge API caching, and real-time collaborative workspaces.',
        totalBudget: 185000,
        nextSeq: 108,
        columns: createDefaultColumns('p1'),
        milestones: [
          { id: 'm1', title: 'Architecture Sign-off & Security Audit', dueDate: relDate(-10), completed: true },
          { id: 'm2', title: 'Enterprise SSO & RBAC Beta Launch', dueDate: relDate(4), completed: false },
          { id: 'm3', title: 'Global Edge Migration & GA Release', dueDate: relDate(22), completed: false },
        ],
        tasks: [
          {
            id: 't1', key: 'FLW-101', columnId: 'p1-inprogress',
            title: 'Implement Enterprise SSO & SAML 2.0',
            description: 'Support Okta, Azure AD, and Google Workspace SAML 2.0 with automatic JIT user provisioning and session audit logs.',
            priority: 'urgent', assigneeId: 'u3', startDate: relDate(-5), dueDate: relDate(2), storyPoints: 8,
            tags: ['Security', 'Backend'], blockedBy: [],
            subtasks: [
              { id: 's1', text: 'Configure SAML metadata parser', done: true },
              { id: 's2', text: 'Implement JWT refresh rotation', done: true },
              { id: 's3', text: 'Write end-to-end Okta integration tests', done: false }
            ],
            timeLogs: [
              { id: 'tl1', userId: 'u3', hours: 14.5, date: relDate(-2), note: 'Core SAML handshake & token logic' },
              { id: 'tl2', userId: 'u1', hours: 3.0, date: relDate(-1), note: 'Security review' }
            ],
            comments: [
              { id: 'c1', authorId: 'u4', text: 'Our IT team is ready to test the Okta sandbox as soon as this lands.', createdAt: '3 hours ago' },
              { id: 'c2', authorId: 'u3', text: 'Sandbox endpoint will be live by tomorrow afternoon.', createdAt: '1 hour ago' }
            ]
          },
          {
            id: 't2', key: 'FLW-102', columnId: 'p1-inprogress',
            title: 'Redesign Billing & Seat Utilization UI',
            description: 'Interactive seat allocation charts, downloadable PDF invoices, and instant Stripe plan upgrades.',
            priority: 'high', assigneeId: 'u5', startDate: relDate(-3), dueDate: relDate(5), storyPoints: 5,
            tags: ['Design', 'Frontend'], blockedBy: ['FLW-101'],
            subtasks: [
              { id: 's4', text: 'Finalize dark mode contrast tokens', done: true },
              { id: 's5', text: 'Build usage breakdown progress bars', done: false }
            ],
            timeLogs: [{ id: 'tl3', userId: 'u5', hours: 11.0, date: relDate(-1), note: 'Figma specs & React components' }],
            comments: []
          },
          {
            id: 't3', key: 'FLW-103', columnId: 'p1-inreview',
            title: 'Fix WebSocket Reconnection Memory Leak',
            description: 'Clean up stale workspace event listeners on rapid project switching.',
            priority: 'urgent', assigneeId: 'u3', startDate: relDate(-4), dueDate: relDate(-1), storyPoints: 3,
            tags: ['Bug', 'Backend'], blockedBy: [],
            subtasks: [{ id: 's6', text: 'Heap snapshot verification', done: true }],
            timeLogs: [{ id: 'tl4', userId: 'u3', hours: 6.5, date: relDate(-1), note: 'Profiling & patch' }],
            comments: []
          },
          {
            id: 't4', key: 'FLW-104', columnId: 'p1-todo',
            title: 'Granular Audit Log CSV & JSON Exporter',
            description: 'Allow workspace admins to export compliance audit trails filtered by date range and actor.',
            priority: 'medium', assigneeId: 'u2', startDate: relDate(2), dueDate: relDate(10), storyPoints: 5,
            tags: ['Compliance', 'Backend'], blockedBy: [],
            subtasks: [],
            timeLogs: [],
            comments: []
          },
          {
            id: 't5', key: 'FLW-105', columnId: 'p1-done',
            title: 'Migrate Read APIs to Global Edge Workers',
            description: 'Reduced global p95 API latency from 240ms to 42ms.',
            priority: 'high', assigneeId: 'u3', startDate: relDate(-14), dueDate: relDate(-6), storyPoints: 8,
            tags: ['DevOps', 'Backend'], blockedBy: [],
            subtasks: [{ id: 's7', text: 'Load test 15k req/s', done: true }],
            timeLogs: [{ id: 'tl5', userId: 'u3', hours: 22.0, date: relDate(-7), note: 'Edge deployment & telemetry' }],
            comments: []
          },
          {
            id: 't6', key: 'FLW-106', columnId: 'p1-inprogress',
            title: 'Command Palette (Cmd+K) & Global Search',
            description: 'Fuzzy search across tasks, docs, issues, and meetings with keyboard navigation.',
            priority: 'medium', assigneeId: 'u5', startDate: relDate(-2), dueDate: relDate(7), storyPoints: 5,
            tags: ['Frontend', 'UX'], blockedBy: [],
            subtasks: [],
            timeLogs: [{ id: 'tl6', userId: 'u5', hours: 8.0, date: relDate(-1), note: 'Keyboard nav prototype' }],
            comments: []
          },
          {
            id: 't7', key: 'FLW-107', columnId: 'p1-inprogress',
            title: 'API Rate Limiter Burst Configuration',
            description: 'Configure tiered burst limits for enterprise API keys.',
            priority: 'low', assigneeId: 'u1', startDate: relDate(-1), dueDate: relDate(8), storyPoints: 2,
            tags: ['Security'], blockedBy: [],
            subtasks: [],
            timeLogs: [{ id: 'tl7', userId: 'u1', hours: 4.0, date: relDate(0), note: 'Redis sliding window config' }],
            comments: []
          }
        ],
        issues: [
          { id: 'iss1', key: 'ISS-101', title: 'SAML assertion clock skew on Azure AD', type: 'Bug', severity: 'critical', status: 'Investigating', assigneeId: 'u3', linkedTaskKey: 'FLW-101', notes: 'Add 60-second clock skew tolerance to SAML validator.' },
          { id: 'iss2', key: 'RSK-102', title: 'Third-party Stripe webhook latency during peak billing', type: 'Risk', severity: 'high', status: 'Open', assigneeId: 'u2', linkedTaskKey: 'FLW-102', notes: 'Mitigation: Implement idempotent SQS dead-letter queue.' },
          { id: 'iss3', key: 'ISS-103', title: 'Safari 17 CSS backdrop-blur flicker in drawers', type: 'Bug', severity: 'low', status: 'Resolved', assigneeId: 'u5', linkedTaskKey: 'FLW-106', notes: 'Resolved with hardware-accelerated transform3d.' }
        ],
        docs: [
          { id: 'd1', title: 'Platform v2 System Architecture', category: 'Architecture', version: 'v2.4', authorId: 'u1', updatedAt: '2 hours ago', content: '# System Architecture Overview\n\nFlowBoard v2 uses a multi-region edge API layer backed by PostgreSQL with Row-Level Security (RLS) for strict tenant isolation.\n\n## Core Services\n- **Auth & RBAC Gateway**: SAML 2.0, OAuth2, and scoped JWTs.\n- **Realtime Sync Engine**: WebSockets with CRDT conflict resolution.\n- **Audit Pipeline**: Immutable append-only event stream.' },
          { id: 'd2', title: 'REST & GraphQL API Specification', category: 'API Specs', version: 'v1.8', authorId: 'u3', updatedAt: 'Yesterday', content: '# API Authentication\n\nAll requests require `Authorization: Bearer <token>`.\n\n## Rate Limits\n- Standard: 1,000 req/min\n- Enterprise: 10,000 req/min with burst allowance.' },
          { id: 'd3', title: 'Enterprise Client Onboarding SOP', category: 'SOPs', version: 'v1.2', authorId: 'u2', updatedAt: '3 days ago', content: '# Onboarding Checklist\n\n1. Provision dedicated tenant namespace.\n2. Configure IdP SAML metadata.\n3. Invite Client Stakeholders with Viewer role.\n4. Schedule kickoff review.' }
        ],
        expenses: [
          { id: 'e1', title: 'AWS Multi-Region Infrastructure (Q4)', category: 'Cloud/Infrastructure', amount: 18500, date: relDate(-12), submittedBy: 'u1', status: 'Approved' },
          { id: 'e2', title: 'External SOC2 Penetration Test', category: 'Engineering', amount: 24000, date: relDate(-5), submittedBy: 'u2', status: 'Approved' },
          { id: 'e3', title: 'Figma Enterprise Annual Seats', category: 'Design', amount: 6400, date: relDate(-2), submittedBy: 'u5', status: 'Pending' },
          { id: 'e4', title: 'Datadog APM & Log Retention', category: 'Software Licenses', amount: 4800, date: relDate(-1), submittedBy: 'u3', status: 'Pending' }
        ],
        meetings: [
          {
            id: 'mt1', title: 'Sprint 14 Architecture & SSO Review', date: relDate(-1), duration: '42:15', hostId: 'u2',
            attendees: ['u1', 'u2', 'u3', 'u4'], status: 'Recorded',
            chapters: [
              { time: '00:00', pct: 0, label: 'Sprint KPIs & Velocity' },
              { time: '11:30', pct: 28, label: 'SAML 2.0 Demo & Clock Skew' },
              { time: '26:45', pct: 64, label: 'Client Pilot Rollout Plan' },
              { time: '36:10', pct: 86, label: 'Action Items & Next Steps' }
            ],
            transcript: 'Sarah: Welcome everyone to the Sprint 14 review. Marcus, let\'s walk through the SAML 2.0 handshake.\nMarcus: We completed the core OAuth2 and SAML flows. We spotted a minor clock skew edge case on Azure AD which is tracked in ISS-101.\nElena: Great progress—our security team would love a downloadable compliance PDF once SSO is live.',
            actionItems: [
              { id: 'ai1', text: 'Add downloadable SOC2 compliance summary to Admin settings', assigneeId: 'u3', converted: false },
              { id: 'ai2', text: 'Share Okta sandbox credentials with ClientCorp IT team', assigneeId: 'u2', converted: true }
            ]
          },
          {
            id: 'mt2', title: 'Weekly Client Stakeholder Sync', date: relDate(2), duration: '30:00', hostId: 'u2',
            attendees: ['u2', 'u4', 'u5'], status: 'Upcoming',
            chapters: [{ time: '00:00', pct: 0, label: 'Agenda Walkthrough' }],
            transcript: 'Upcoming meeting. Agenda: Review redesigned billing dashboard and confirm GA rollout date.',
            actionItems: [
              { id: 'ai3', text: 'Prepare interactive billing prototype for Elena', assigneeId: 'u5', converted: false }
            ]
          }
        ],
        repo: {
          name: 'flowboard-corp/saas-platform-v2',
          branch: 'main',
          cloneUrl: 'git@github.com:flowboard-corp/saas-platform-v2.git',
          ciStatus: 'Passing',
          lastBuildTime: '12 mins ago',
          prs: [
            { id: 'pr1', number: 421, title: 'feat(auth): SAML 2.0 JIT provisioning & clock skew fix', authorId: 'u3', branch: 'feat/saml-jit', status: 'Open', linkedTask: 'FLW-101' },
            { id: 'pr2', number: 418, title: 'fix(ws): cleanup event listeners on workspace switch', authorId: 'u3', branch: 'fix/ws-leak', status: 'Merged', linkedTask: 'FLW-103' },
            { id: 'pr3', number: 415, title: 'ui(billing): responsive seat utilization chart', authorId: 'u5', branch: 'ui/billing-v2', status: 'Review Needed', linkedTask: 'FLW-102' }
          ],
          commits: [
            { id: 'cm1', hash: 'a9f3c21', message: 'chore(ci): add SAML e2e test stage', authorId: 'u3', time: '22 mins ago' },
            { id: 'cm2', hash: '7e1b094', message: 'feat(ui): dark mode tokens for invoice table', authorId: 'u5', time: '3 hours ago' },
            { id: 'cm3', hash: '3d8a112', message: 'perf(edge): enable stale-while-revalidate headers', authorId: 'u1', time: 'Yesterday' }
          ],
          deployments: [
            { env: 'Production', version: 'v2.14.2', status: 'Healthy', time: '4 hours ago' },
            { env: 'Staging', version: 'v2.15.0-rc1', status: 'Healthy', time: '20 mins ago' },
            { env: 'Development', version: 'v2.15.0-dev.48', status: 'Building', time: 'Just now' }
          ]
        },
        automations: [
          { id: 'aut1', name: 'Auto-complete subtasks on Done', trigger: 'When Task moves to Done', action: 'Mark all subtasks complete', enabled: true, runs: 42 },
          { id: 'aut2', name: 'Escalate Critical Issues', trigger: 'When Critical Issue is created', action: 'Notify Project Manager & Admin', enabled: true, runs: 7 },
          { id: 'aut3', name: 'Budget Burn Alert', trigger: 'When Budget Spend exceeds 85%', action: 'Flag Project Health as At Risk', enabled: true, runs: 1 },
          { id: 'aut4', name: 'Auto-assign PR Reviewers', trigger: 'When PR opens linked to Security tag', action: 'Request review from Alex Morgan', enabled: false, runs: 19 }
        ]
      },
      {
        id: 'p2',
        name: 'AI Analytics Engine',
        key: 'AIE',
        color: '#8b5cf6',
        health: 'at-risk',
        charter: 'Build a real-time predictive analytics pipeline and natural-language SQL assistant for enterprise dashboards.',
        totalBudget: 120000,
        nextSeq: 205,
        columns: createDefaultColumns('p2'),
        milestones: [
          { id: 'm21', title: 'Vector Indexing Pipeline Ready', dueDate: relDate(-3), completed: true },
          { id: 'm22', title: 'NL-to-SQL Accuracy > 94%', dueDate: relDate(6), completed: false }
        ],
        tasks: [
          {
            id: 't21', key: 'AIE-201', columnId: 'p2-inprogress',
            title: 'Fine-tune NL-to-SQL Query Planner',
            description: 'Reduce hallucinated joins on multi-schema enterprise warehouses.',
            priority: 'urgent', assigneeId: 'u3', startDate: relDate(-6), dueDate: relDate(-1), storyPoints: 13,
            tags: ['AI', 'Backend'], blockedBy: [],
            subtasks: [{ id: 's21', text: 'Curate 500 golden SQL pairs', done: true }, { id: 's22', text: 'Run benchmark suite', done: false }],
            timeLogs: [{ id: 'tl21', userId: 'u3', hours: 28.0, date: relDate(-2), note: 'Model evals & prompt tuning' }],
            comments: []
          },
          {
            id: 't22', key: 'AIE-202', columnId: 'p2-todo',
            title: 'Streaming Chart Visualization Widgets',
            description: 'Render live token-streamed query results as interactive bar/line charts.',
            priority: 'high', assigneeId: 'u5', startDate: relDate(1), dueDate: relDate(9), storyPoints: 8,
            tags: ['Frontend', 'Design'], blockedBy: ['AIE-201'],
            subtasks: [],
            timeLogs: [],
            comments: []
          },
          {
            id: 't23', key: 'AIE-203', columnId: 'p2-done',
            title: 'Provision GPU Inference Autoscaler',
            description: 'Scale inference replicas from 1 to 8 based on queue depth.',
            priority: 'high', assigneeId: 'u1', startDate: relDate(-12), dueDate: relDate(-4), storyPoints: 5,
            tags: ['DevOps'], blockedBy: [],
            subtasks: [],
            timeLogs: [{ id: 'tl23', userId: 'u1', hours: 16.0, date: relDate(-5), note: 'K8s HPA & GPU node pools' }],
            comments: []
          }
        ],
        issues: [
          { id: 'iss21', key: 'RSK-201', title: 'GPU cluster cost overrun if autoscaler spikes', type: 'Risk', severity: 'critical', status: 'Open', assigneeId: 'u1', linkedTaskKey: 'AIE-203', notes: 'Set hard daily spend cap at $450/day.' }
        ],
        docs: [
          { id: 'd21', title: 'NL-to-SQL Evaluation Benchmarks', category: 'Architecture', version: 'v1.3', authorId: 'u3', updatedAt: '5 hours ago', content: '# Evaluation Metrics\n\nCurrent execution accuracy sits at **91.4%**. Target for GA is **94.0%**.' }
        ],
        expenses: [
          { id: 'e21', title: 'AWS H100 GPU Cluster', category: 'Cloud/Infrastructure', amount: 42000, date: relDate(-8), submittedBy: 'u1', status: 'Approved' },
          { id: 'e22', title: 'LLM API Evaluation Credits', category: 'Engineering', amount: 11500, date: relDate(-2), submittedBy: 'u3', status: 'Approved' }
        ],
        meetings: [
          {
            id: 'mt21', title: 'AI Accuracy & Cost Review', date: relDate(-2), duration: '35:00', hostId: 'u1',
            attendees: ['u1', 'u2', 'u3'], status: 'Recorded',
            chapters: [{ time: '00:00', pct: 0, label: 'Accuracy Metrics' }, { time: '18:00', pct: 52, label: 'GPU Spend Caps' }],
            transcript: 'Alex: We need to keep inference latency under 800ms while capping GPU spend.',
            actionItems: [{ id: 'ai21', text: 'Implement semantic query cache in Redis', assigneeId: 'u3', converted: false }]
          }
        ],
        repo: {
          name: 'flowboard-corp/ai-analytics-engine',
          branch: 'main',
          cloneUrl: 'git@github.com:flowboard-corp/ai-analytics-engine.git',
          ciStatus: 'Running',
          lastBuildTime: '2 mins ago',
          prs: [{ id: 'pr21', number: 88, title: 'feat(sql): schema pruning for large warehouses', authorId: 'u3', branch: 'feat/schema-prune', status: 'Open', linkedTask: 'AIE-201' }],
          commits: [{ id: 'cm21', hash: 'f4b2e19', message: 'test(eval): add 120 join-heavy queries', authorId: 'u3', time: '1 hour ago' }],
          deployments: [{ env: 'Staging', version: 'v0.9.4', status: 'Healthy', time: '2 hours ago' }]
        },
        automations: [
          { id: 'aut21', name: 'Budget Burn Alert', trigger: 'When Budget Spend exceeds 85%', action: 'Flag Project Health as At Risk', enabled: true, runs: 2 }
        ]
      },
      {
        id: 'p3',
        name: 'Mobile App Redesign',
        key: 'MOB',
        color: '#10b981',
        health: 'on-track',
        charter: 'Deliver a 60fps offline-first iOS and Android experience with gesture navigation and biometric security.',
        totalBudget: 95000,
        nextSeq: 304,
        columns: createDefaultColumns('p3'),
        milestones: [
          { id: 'm31', title: 'TestFlight Internal Beta', dueDate: relDate(5), completed: false }
        ],
        tasks: [
          {
            id: 't31', key: 'MOB-301', columnId: 'p3-inprogress',
            title: 'Gesture-Driven Swipe Actions',
            description: 'Smooth swipe-to-complete and swipe-to-snooze with haptic feedback.',
            priority: 'high', assigneeId: 'u5', startDate: relDate(-4), dueDate: relDate(3), storyPoints: 5,
            tags: ['Mobile', 'Design'], blockedBy: [],
            subtasks: [{ id: 's31', text: 'Spring physics tuning', done: true }],
            timeLogs: [{ id: 'tl31', userId: 'u5', hours: 15.0, date: relDate(-1), note: 'Reanimated gesture handlers' }],
            comments: []
          },
          {
            id: 't32', key: 'MOB-302', columnId: 'p3-done',
            title: 'OLED True Dark Mode Theme',
            description: 'Calibrated elevation surfaces for battery efficiency on OLED displays.',
            priority: 'medium', assigneeId: 'u5', startDate: relDate(-10), dueDate: relDate(-3), storyPoints: 3,
            tags: ['Design'], blockedBy: [],
            subtasks: [],
            timeLogs: [{ id: 'tl32', userId: 'u5', hours: 9.0, date: relDate(-4), note: 'Color token audit' }],
            comments: []
          }
        ],
        issues: [],
        docs: [
          { id: 'd31', title: 'Mobile Design System Tokens', category: 'Design', version: 'v2.1', authorId: 'u5', updatedAt: 'Yesterday', content: '# Mobile Typography & Spacing\n\nUses 4pt grid system with dynamic type scaling.' }
        ],
        expenses: [
          { id: 'e31', title: 'iOS & Android Test Device Lab', category: 'Engineering', amount: 4200, date: relDate(-10), submittedBy: 'u2', status: 'Approved' }
        ],
        meetings: [],
        repo: {
          name: 'flowboard-corp/mobile-app',
          branch: 'main',
          cloneUrl: 'git@github.com:flowboard-corp/mobile-app.git',
          ciStatus: 'Passing',
          lastBuildTime: '1 hour ago',
          prs: [],
          commits: [{ id: 'cm31', hash: '9c1d44a', message: 'feat(theme): oled dark mode surfaces', authorId: 'u5', time: 'Yesterday' }],
          deployments: [{ env: 'TestFlight', version: 'v3.0.0-beta.2', status: 'Healthy', time: 'Yesterday' }]
        },
        automations: []
      }
    ]
  };
}

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================
export default function App() {
  const [data, setData] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch (e) {}
    return getInitialData();
  });

  const [currentUserId, setCurrentUserId] = useState(null); // null = show login screen
  const [loginEmail, setLoginEmail] = useState('alex@flowboard.io');
  const [loginPassword, setLoginPassword] = useState('••••••••••••');

  // Navigation state
  const [navMode, setNavMode] = useState('portfolio'); // 'portfolio' | 'mywork' | 'team' | 'project'
  const [activeProjectId, setActiveProjectId] = useState('p1');
  const [projectTab, setProjectTab] = useState('overview'); // overview, board, timeline, issues, docs, resources, budget, meetings, repo, automations
  const [boardSubView, setBoardSubView] = useState('kanban'); // 'kanban' | 'list'
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Filters & Modals
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [activeTaskId, setActiveTaskId] = useState(null);
  const [showNewTaskModal, setShowNewTaskModal] = useState(false);
  const [newTaskDefaultCol, setNewTaskDefaultCol] = useState(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [showNewIssueModal, setShowNewIssueModal] = useState(false);
  const [showNewExpenseModal, setShowNewExpenseModal] = useState(false);
  const [showNewRuleModal, setShowNewRuleModal] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [toasts, setToasts] = useState([]);

  // Live Time Tracker State
  const [activeTimer, setActiveTimer] = useState(null); // { projectId, taskId, taskKey, startedAt, elapsedSec }

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {}
  }, [data]);

  // Apply Dark Mode class
  useEffect(() => {
    const root = document.documentElement;
    if (data.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
  }, [data.theme]);

  // Live timer tick
  useEffect(() => {
    if (!activeTimer) return;
    const interval = setInterval(() => {
      setActiveTimer(prev => prev ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : null);
    }, 1000);
    return () => clearInterval(interval);
  }, [Boolean(activeTimer)]);

  const currentUser = useMemo(
    () => data.users.find(u => u.id === currentUserId) || null,
    [data.users, currentUserId]
  );

  const perms = useMemo(
    () => getPermissions(currentUser?.role || 'viewer'),
    [currentUser?.role]
  );

  // Accessible projects for current user
  const accessibleProjects = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role === 'admin') return data.projects;
    return data.projects.filter(p => (currentUser.projectIds || []).includes(p.id));
  }, [data.projects, currentUser]);

  const activeProject = useMemo(
    () => accessibleProjects.find(p => p.id === activeProjectId) || accessibleProjects[0] || data.projects[0],
    [accessibleProjects, activeProjectId, data.projects]
  );

  // Toast Helper
  const addToast = (message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  };

  // Audit Log Helper
  const logAudit = (action, target, project = 'Workspace') => {
    if (!currentUser) return;
    setData(prev => ({
      ...prev,
      auditLog: [
        { id: 'a-' + Date.now(), userId: currentUser.id, action, target, project, time: 'Just now' },
        ...prev.auditLog.slice(0, 29)
      ]
    }));
  };

  // Update Active Project Helper
  const updateProject = (projectId, updater) => {
    setData(prev => ({
      ...prev,
      projects: prev.projects.map(p => p.id === projectId ? updater(p) : p)
    }));
  };

  // Compute project spend (labor + approved expenses)
  const getProjectFinancials = (project) => {
    let laborSpend = 0;
    let totalHours = 0;
    project.tasks.forEach(t => {
      (t.timeLogs || []).forEach(tl => {
        const u = data.users.find(x => x.id === tl.userId);
        const rate = u ? u.hourlyRate : 120;
        laborSpend += tl.hours * rate;
        totalHours += tl.hours;
      });
    });
    const approvedExpenses = (project.expenses || [])
      .filter(e => e.status === 'Approved')
      .reduce((sum, e) => sum + e.amount, 0);
    const actualSpend = Math.round(laborSpend + approvedExpenses);
    const remaining = project.totalBudget - actualSpend;
    const burnRate = project.totalBudget > 0 ? Math.round((actualSpend / project.totalBudget) * 100) : 0;
    return { laborSpend: Math.round(laborSpend), approvedExpenses, actualSpend, remaining, burnRate, totalHours };
  };

  // Timer controls
  const startTimer = (projectId, task) => {
    if (!perms.canLogTime) {
      addToast('Permission restricted for Viewer role', 'error');
      return;
    }
    if (activeTimer) stopTimer();
    setActiveTimer({ projectId, taskId: task.id, taskKey: task.key, startedAt: Date.now(), elapsedSec: 0 });
    addToast(`Timer started for ${task.key}`, 'success');
  };

  const stopTimer = () => {
    if (!activeTimer || !currentUser) return;
    const loggedHours = Math.max(0.25, Number((activeTimer.elapsedSec / 3600).toFixed(2)));
    updateProject(activeTimer.projectId, p => ({
      ...p,
      tasks: p.tasks.map(t => t.id === activeTimer.taskId ? {
        ...t,
        timeLogs: [
          ...(t.timeLogs || []),
          { id: 'tl-' + Date.now(), userId: currentUser.id, hours: loggedHours, date: relDate(0), note: 'Tracked via live timer' }
        ]
      } : t)
    }));
    addToast(`Logged ${loggedHours}h to ${activeTimer.taskKey}`, 'success');
    setActiveTimer(null);
  };

  const formatTimer = (sec) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  };

  // Login Handler
  const handleLoginSubmit = (e) => {
    e.preventDefault();
    const found = data.users.find(u => u.email.toLowerCase() === loginEmail.trim().toLowerCase());
    if (found) {
      setCurrentUserId(found.id);
      setNavMode('portfolio');
      addToast(`Signed in as ${found.name} (${ROLES[found.role].label})`, 'success');
    } else {
      addToast('User not found. Try one of the demo accounts below.', 'error');
    }
  };

  const quickLogin = (userId) => {
    const u = data.users.find(x => x.id === userId);
    if (!u) return;
    setCurrentUserId(u.id);
    setNavMode('portfolio');
    if (u.role === 'viewer' && (projectTab === 'budget' || projectTab === 'repo')) {
      setProjectTab('overview');
    }
    addToast(`Switched to ${u.name} (${ROLES[u.role].label})`, 'success');
  };

  const handleResetDemo = () => {
    setConfirmDialog({
      title: 'Reset Enterprise Demo Data?',
      message: 'This will restore all default projects, users, budgets, tasks, docs, and recordings.',
      onConfirm: () => {
        const theme = data.theme;
        const fresh = getInitialData();
        fresh.theme = theme;
        setData(fresh);
        setActiveTimer(null);
        setActiveTaskId(null);
        addToast('Workspace reset to demo defaults', 'success');
      }
    });
  };

  // ============================================================================
  // RENDER LOGIN SCREEN IF NOT AUTHENTICATED
  // ============================================================================
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-center items-center p-4 relative overflow-hidden">
        {/* Background subtle gradients */}
        <div className="absolute -top-40 -left-40 w-96 h-96 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-purple-500/15 rounded-full blur-3xl pointer-events-none" />

        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-5 bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden z-10">
          {/* Left Panel: Brand & Form */}
          <div className="lg:col-span-2 p-8 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-md">
                    <FolderKanban className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="font-bold text-lg tracking-tight leading-none">FlowBoard</h1>
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600 dark:text-indigo-400">Enterprise</span>
                  </div>
                </div>
                <button
                  onClick={() => setData(d => ({ ...d, theme: d.theme === 'dark' ? 'light' : 'dark' }))}
                  className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  {data.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </button>
              </div>

              <h2 className="text-xl font-bold mb-1">Sign in to Workspace</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">Enter your credentials or choose a role card to test RBAC permissions.</p>

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Work Email</label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={e => setLoginEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={e => setLoginPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm shadow-indigo-500/25 transition-all"
                >
                  Sign In
                </button>
              </form>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-400">
              <Shield className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>SOC2 Type II • Role-Based Access Control Enabled</span>
            </div>
          </div>

          {/* Right Panel: One-Click Demo Role Cards */}
          <div className="lg:col-span-3 p-8 bg-slate-50/70 dark:bg-slate-900/50">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">One-Click Demo Access</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">Instantly test permission levels across 4 enterprise personas</p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">RBAC Live</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.users.slice(0, 4).map(u => {
                const rMeta = ROLES[u.role];
                return (
                  <button
                    key={u.id}
                    onClick={() => quickLogin(u.id)}
                    className="text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 hover:shadow-md transition-all group flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className={`w-9 h-9 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shadow-xs`}>
                          {u.initials}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${rMeta.badge}`}>
                          {rMeta.label}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">{u.name}</p>
                      <p className="text-[11px] font-mono text-slate-400 mb-2">{u.email}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{rMeta.desc}</p>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-medium text-indigo-600 dark:text-indigo-400">
                      <span>Sign in as {u.name.split(' ')[0]}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // PROJECT TABS DEFINITION
  // ============================================================================
  const PROJECT_TABS = [
    { id: 'overview',    label: 'Overview',    icon: LayoutDashboard },
    { id: 'board',       label: 'Board & Tasks', icon: Kanban },
    { id: 'timeline',    label: 'Timeline',    icon: Calendar },
    { id: 'issues',      label: 'Issues & Risks', icon: AlertTriangle },
    { id: 'docs',        label: 'Docs',        icon: FileText },
    { id: 'resources',   label: 'Resources',   icon: Users },
    { id: 'budget',      label: 'Budget',      icon: DollarSign, restricted: !perms.canViewBudget },
    { id: 'meetings',    label: 'Meetings',    icon: Video },
    { id: 'repo',        label: 'Repository',  icon: GitBranch, restricted: !perms.canViewRepo },
    { id: 'automations', label: 'Automations', icon: Zap, restricted: !perms.canManageAutomations },
  ];

  // ============================================================================
  // MAIN AUTHENTICATED SHELL
  // ============================================================================
  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div onClick={() => setMobileMenuOpen(false)} className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-30 lg:hidden" />
      )}

      {/* ==================== LEFT SIDEBAR ==================== */}
      <aside className={`fixed lg:static inset-y-0 left-0 z-40 bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800 flex flex-col transition-all duration-200 shrink-0 ${mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'} ${sidebarCollapsed ? 'lg:w-16 w-64' : 'w-64'}`}>
        {/* Brand Header */}
        <div className="h-14 px-3.5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-purple-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <FolderKanban className="w-4 h-4" />
            </div>
            {!sidebarCollapsed && (
              <div className="truncate">
                <span className="font-bold text-sm tracking-tight block leading-none">FlowBoard</span>
                <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Enterprise</span>
              </div>
            )}
          </div>
          <button onClick={() => setSidebarCollapsed(c => !c)} className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <button onClick={() => setMobileMenuOpen(false)} className="lg:hidden p-1.5 text-slate-400">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Timer Widget */}
        {activeTimer && (
          <div className="mx-2.5 mt-3 p-2.5 rounded-xl bg-indigo-600 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider text-indigo-200 font-semibold">Tracking {activeTimer.taskKey}</p>
                {!sidebarCollapsed && <p className="text-sm font-mono font-bold">{formatTimer(activeTimer.elapsedSec)}</p>}
              </div>
              <button onClick={stopTimer} title="Stop & Log Time" className="p-1.5 rounded-lg bg-white/20 hover:bg-white/30 transition-colors shrink-0">
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            </div>
          </div>
        )}

        {/* Sidebar Scrollable Nav */}
        <div className="flex-1 overflow-y-auto py-4 px-2.5 space-y-6">
          {/* Global Portfolio Nav */}
          <div>
            {!sidebarCollapsed && <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Workspace</p>}
            <nav className="space-y-1">
              <SidebarBtn active={navMode === 'portfolio'} collapsed={sidebarCollapsed} icon={LayoutDashboard} label="Overall Portfolio" onClick={() => { setNavMode('portfolio'); setMobileMenuOpen(false); }} />
              <SidebarBtn active={navMode === 'mywork'} collapsed={sidebarCollapsed} icon={CheckSquare} label="My Work & Time" onClick={() => { setNavMode('mywork'); setMobileMenuOpen(false); }} />
              {perms.canViewUsers && (
                <SidebarBtn active={navMode === 'team'} collapsed={sidebarCollapsed} icon={Shield} label="Team & Permissions" onClick={() => { setNavMode('team'); setMobileMenuOpen(false); }} />
              )}
            </nav>
          </div>

          {/* Projects List */}
          <div>
            <div className="flex items-center justify-between px-2.5 mb-1.5">
              {!sidebarCollapsed && <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Projects ({accessibleProjects.length})</p>}
              {!sidebarCollapsed && perms.canCreateProject && (
                <button onClick={() => setShowNewProjectModal(true)} title="New Project" className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/10">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="space-y-1">
              {accessibleProjects.map(p => {
                const isActive = navMode === 'project' && activeProject?.id === p.id;
                const hMeta = HEALTH_META[p.health] || HEALTH_META['on-track'];
                return (
                  <button
                    key={p.id}
                    onClick={() => { setActiveProjectId(p.id); setNavMode('project'); setMobileMenuOpen(false); }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${isActive ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                      {!sidebarCollapsed && <span className="truncate">{p.name}</span>}
                    </div>
                    {!sidebarCollapsed && (
                      <span title={hMeta.label} className={`w-2 h-2 rounded-full shrink-0 ${hMeta.dot}`} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sidebar Footer: User Profile, Quick Role Switcher & Reset */}
        <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2 shrink-0">
          {!sidebarCollapsed && (
            <div className="px-2 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-1.5">
                <span className={`w-7 h-7 rounded-full ${currentUser.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0`}>
                  {currentUser.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">{currentUser.name}</p>
                  <p className="text-[10px] text-slate-400 truncate">{ROLES[currentUser.role].label}</p>
                </div>
              </div>
              <select
                value={currentUser.id}
                onChange={e => quickLogin(e.target.value)}
                title="Quick Switch Role"
                className="w-full text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 outline-none cursor-pointer"
              >
                {data.users.slice(0, 4).map(u => (
                  <option key={u.id} value={u.id}>Switch: {u.name} ({u.role.toUpperCase()})</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button onClick={handleResetDemo} title="Reset Demo Data" className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors">
              <RefreshCw className="w-3.5 h-3.5" />
              {!sidebarCollapsed && <span>Reset</span>}
            </button>
            <button onClick={() => setCurrentUserId(null)} title="Sign Out" className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <LogOut className="w-3.5 h-3.5" />
              {!sidebarCollapsed && <span>Logout</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* ==================== MAIN CONTENT AREA ==================== */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Navbar */}
        <header className="h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setMobileMenuOpen(true)} className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
              <Menu className="w-5 h-5" />
            </button>
            {navMode === 'portfolio' && <h1 className="text-base font-bold truncate">Executive Portfolio Dashboard</h1>}
            {navMode === 'mywork' && <h1 className="text-base font-bold truncate">My Work & Weekly Timesheets</h1>}
            {navMode === 'team' && <h1 className="text-base font-bold truncate">Team Directory & RBAC Permissions</h1>}
            {navMode === 'project' && activeProject && (
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeProject.color }} />
                <h1 className="text-base font-bold truncate">{activeProject.name}</h1>
                <span className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${HEALTH_META[activeProject.health]?.badge}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[activeProject.health]?.dot}`} />
                  {HEALTH_META[activeProject.health]?.label}
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Role Pill */}
            <span className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${ROLES[currentUser.role].badge}`}>
              <Shield className="w-3 h-3" />
              {ROLES[currentUser.role].label}
            </span>

            {navMode === 'project' && perms.canEditTasks && (
              <button
                onClick={() => { setNewTaskDefaultCol(activeProject.columns[1]?.id || activeProject.columns[0]?.id); setShowNewTaskModal(true); }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Task</span>
              </button>
            )}

            <button
              onClick={() => setData(d => ({ ...d, theme: d.theme === 'dark' ? 'light' : 'dark' }))}
              title="Toggle Theme"
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {data.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Project Horizontal Modular Tabs */}
        {navMode === 'project' && activeProject && (
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 lg:px-6 flex items-center gap-1 overflow-x-auto shrink-0">
            {PROJECT_TABS.map(tab => {
              const Icon = tab.icon;
              const isActive = projectTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => {
                    if (tab.restricted) {
                      addToast(`${tab.label} is restricted for ${ROLES[currentUser.role].label}`, 'error');
                      return;
                    }
                    setProjectTab(tab.id);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-3 text-xs font-medium border-b-2 whitespace-nowrap transition-colors ${
                    isActive
                      ? 'border-indigo-600 text-indigo-600 dark:text-indigo-400'
                      : tab.restricted
                      ? 'border-transparent text-slate-300 dark:text-slate-600 cursor-not-allowed'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.restricted && <Lock className="w-3 h-3 opacity-70" />}
                </button>
              );
            })}
          </div>
        )}

        {/* Dynamic Workspace Viewport */}
        <main className="flex-1 overflow-auto">
          {navMode === 'portfolio' && (
            <PortfolioDashboard
              projects={accessibleProjects}
              users={data.users}
              auditLog={data.auditLog}
              getProjectFinancials={getProjectFinancials}
              onSelectProject={(id) => { setActiveProjectId(id); setNavMode('project'); setProjectTab('overview'); }}
            />
          )}

          {navMode === 'mywork' && (
            <MyWorkView
              projects={accessibleProjects}
              currentUser={currentUser}
              onOpenTask={(projId, taskId) => { setActiveProjectId(projId); setNavMode('project'); setProjectTab('board'); setActiveTaskId(taskId); }}
            />
          )}

          {navMode === 'team' && perms.canViewUsers && (
            <TeamPermissionsView
              users={data.users}
              projects={data.projects}
              canManage={perms.canManageUsers}
              onUpdateUserRole={(userId, newRole) => {
                setData(prev => ({ ...prev, users: prev.users.map(u => u.id === userId ? { ...u, role: newRole } : u) }));
                logAudit('changed user role', `${data.users.find(u => u.id === userId)?.name} → ${ROLES[newRole].label}`);
                addToast('User role updated', 'success');
              }}
              onToggleUserProject={(userId, projectId) => {
                setData(prev => ({
                  ...prev,
                  users: prev.users.map(u => {
                    if (u.id !== userId) return u;
                    const has = (u.projectIds || []).includes(projectId);
                    return { ...u, projectIds: has ? u.projectIds.filter(id => id !== projectId) : [...(u.projectIds || []), projectId] };
                  })
                }));
                addToast('Project access updated', 'success');
              }}
            />
          )}

          {navMode === 'project' && activeProject && (
            <>
              {projectTab === 'overview' && (
                <ProjectOverviewTab
                  project={activeProject}
                  users={data.users}
                  financials={getProjectFinancials(activeProject)}
                  perms={perms}
                  onToggleMilestone={(mId) => {
                    if (!perms.canEditTasks) return addToast('Read-only for Viewer role', 'error');
                    updateProject(activeProject.id, p => ({
                      ...p,
                      milestones: p.milestones.map(m => m.id === mId ? { ...m, completed: !m.completed } : m)
                    }));
                  }}
                />
              )}

              {projectTab === 'board' && (
                <ProjectBoardTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  boardSubView={boardSubView}
                  setBoardSubView={setBoardSubView}
                  searchQuery={searchQuery}
                  setSearchQuery={setSearchQuery}
                  priorityFilter={priorityFilter}
                  setPriorityFilter={setPriorityFilter}
                  assigneeFilter={assigneeFilter}
                  setAssigneeFilter={setAssigneeFilter}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                  onNewTask={(colId) => { setNewTaskDefaultCol(colId); setShowNewTaskModal(true); }}
                  onMoveTask={(taskId, targetColId) => {
                    if (!perms.canDragTasks) return addToast('Drag-and-drop is locked for Viewer role', 'error');
                    const task = activeProject.tasks.find(t => t.id === taskId);
                    const targetCol = activeProject.columns.find(c => c.id === targetColId);
                    if (!task || task.columnId === targetColId) return;
                    const isDone = targetCol?.name.toLowerCase() === 'done';
                    updateProject(activeProject.id, p => ({
                      ...p,
                      tasks: p.tasks.map(t => t.id === taskId ? {
                        ...t,
                        columnId: targetColId,
                        subtasks: isDone ? (t.subtasks || []).map(s => ({ ...s, done: true })) : t.subtasks
                      } : t)
                    }));
                    addToast(`Moved ${task.key} to ${targetCol?.name}`, 'success');
                  }}
                />
              )}

              {projectTab === 'timeline' && (
                <ProjectTimelineTab
                  project={activeProject}
                  users={data.users}
                  onOpenTask={(tId) => setActiveTaskId(tId)}
                />
              )}

              {projectTab === 'issues' && (
                <ProjectIssuesTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onNewIssue={() => setShowNewIssueModal(true)}
                  onUpdateStatus={(issId, status) => {
                    if (!perms.canManageIssues) return addToast('Restricted for Viewer role', 'error');
                    updateProject(activeProject.id, p => ({
                      ...p,
                      issues: p.issues.map(i => i.id === issId ? { ...i, status } : i)
                    }));
                    addToast(`Issue status updated to ${status}`, 'success');
                  }}
                />
              )}

              {projectTab === 'docs' && (
                <ProjectDocsTab
                  project={activeProject}
                  users={data.users}
                  currentUser={currentUser}
                  perms={perms}
                  onSaveDoc={(doc) => {
                    updateProject(activeProject.id, p => {
                      const exists = p.docs.some(d => d.id === doc.id);
                      return {
                        ...p,
                        docs: exists ? p.docs.map(d => d.id === doc.id ? doc : d) : [doc, ...p.docs]
                      };
                    });
                    addToast(`Saved "${doc.title}"`, 'success');
                  }}
                />
              )}

              {projectTab === 'resources' && (
                <ProjectResourcesTab
                  project={activeProject}
                  users={data.users}
                />
              )}

              {projectTab === 'budget' && perms.canViewBudget && (
                <ProjectBudgetTab
                  project={activeProject}
                  users={data.users}
                  financials={getProjectFinancials(activeProject)}
                  perms={perms}
                  onAddExpense={() => setShowNewExpenseModal(true)}
                  onExpenseDecision={(expId, status) => {
                    if (!perms.canApproveBudget) return addToast('Only Admin or PM can approve expenses', 'error');
                    updateProject(activeProject.id, p => ({
                      ...p,
                      expenses: p.expenses.map(e => e.id === expId ? { ...e, status } : e)
                    }));
                    logAudit(`${status.toLowerCase()} expense`, activeProject.expenses.find(e => e.id === expId)?.title, activeProject.name);
                    addToast(`Expense ${status}`, status === 'Approved' ? 'success' : 'info');
                  }}
                />
              )}

              {projectTab === 'meetings' && (
                <ProjectMeetingsTab
                  project={activeProject}
                  users={data.users}
                  perms={perms}
                  onConvertActionItem={(meetingId, actionItem) => {
                    if (!perms.canConvertActionItems) return addToast('Restricted for Viewer role', 'error');
                    const newKey = `${activeProject.key}-${activeProject.nextSeq}`;
                    const todoCol = activeProject.columns[1]?.id || activeProject.columns[0]?.id;
                    updateProject(activeProject.id, p => ({
                      ...p,
                      nextSeq: p.nextSeq + 1,
                      tasks: [
                        {
                          id: 't-' + Date.now(),
                          key: newKey,
                          columnId: todoCol,
                          title: actionItem.text,
                          description: `Converted from meeting action item.`,
                          priority: 'medium',
                          assigneeId: actionItem.assigneeId || currentUser.id,
                          startDate: relDate(0),
                          dueDate: relDate(5),
                          storyPoints: 3,
                          tags: ['Meeting'],
                          blockedBy: [],
                          subtasks: [],
                          timeLogs: [],
                          comments: []
                        },
                        ...p.tasks
                      ],
                      meetings: p.meetings.map(m => m.id === meetingId ? {
                        ...m,
                        actionItems: m.actionItems.map(ai => ai.id === actionItem.id ? { ...ai, converted: true } : ai)
                      } : m)
                    }));
                    addToast(`Action item converted to ${newKey}`, 'success');
                  }}
                />
              )}

              {projectTab === 'repo' && perms.canViewRepo && (
                <ProjectRepoTab
                  project={activeProject}
                  users={data.users}
                  currentUser={currentUser}
                  perms={perms}
                  onTriggerBuild={() => {
                    updateProject(activeProject.id, p => ({ ...p, repo: { ...p.repo, ciStatus: 'Running', lastBuildTime: 'Just now' } }));
                    addToast('CI/CD pipeline triggered...', 'info');
                    setTimeout(() => {
                      updateProject(activeProject.id, p => ({ ...p, repo: { ...p.repo, ciStatus: 'Passing', lastBuildTime: 'Just now' } }));
                      addToast('CI/CD build passed!', 'success');
                    }, 2000);
                  }}
                  onAddPR={(title, branch, linkedTask) => {
                    const nextNum = (activeProject.repo.prs[0]?.number || 100) + 1;
                    updateProject(activeProject.id, p => ({
                      ...p,
                      repo: {
                        ...p.repo,
                        prs: [{ id: 'pr-' + Date.now(), number: nextNum, title, authorId: currentUser.id, branch, status: 'Open', linkedTask }, ...p.repo.prs]
                      }
                    }));
                    addToast(`Opened PR #${nextNum}`, 'success');
                  }}
                />
              )}

              {projectTab === 'automations' && perms.canManageAutomations && (
                <ProjectAutomationsTab
                  project={activeProject}
                  onToggleRule={(ruleId) => {
                    updateProject(activeProject.id, p => ({
                      ...p,
                      automations: p.automations.map(a => a.id === ruleId ? { ...a, enabled: !a.enabled } : a)
                    }));
                    addToast('Automation rule updated', 'success');
                  }}
                  onNewRule={() => setShowNewRuleModal(true)}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* ==================== TASK DETAIL DRAWER ==================== */}
      {activeTaskId && activeProject && (
        <TaskDetailDrawer
          project={activeProject}
          task={activeProject.tasks.find(t => t.id === activeTaskId)}
          users={data.users}
          currentUser={currentUser}
          perms={perms}
          activeTimer={activeTimer}
          onStartTimer={(t) => startTimer(activeProject.id, t)}
          onStopTimer={stopTimer}
          onClose={() => setActiveTaskId(null)}
          onUpdateTask={(updated) => {
            updateProject(activeProject.id, p => ({
              ...p,
              tasks: p.tasks.map(t => t.id === updated.id ? updated : t)
            }));
          }}
          onDeleteTask={(taskId) => {
            setConfirmDialog({
              title: 'Delete Task?',
              message: 'This action cannot be undone.',
              onConfirm: () => {
                updateProject(activeProject.id, p => ({ ...p, tasks: p.tasks.filter(t => t.id !== taskId) }));
                setActiveTaskId(null);
                addToast('Task deleted', 'info');
              }
            });
          }}
          addToast={addToast}
        />
      )}

      {/* ==================== MODALS ==================== */}
      {showNewTaskModal && activeProject && (
        <NewTaskModal
          project={activeProject}
          users={data.users}
          defaultCol={newTaskDefaultCol}
          onClose={() => setShowNewTaskModal(false)}
          onCreate={(taskData) => {
            const key = `${activeProject.key}-${activeProject.nextSeq}`;
            updateProject(activeProject.id, p => ({
              ...p,
              nextSeq: p.nextSeq + 1,
              tasks: [{ id: 't-' + Date.now(), key, ...taskData, blockedBy: [], subtasks: [], timeLogs: [], comments: [] }, ...p.tasks]
            }));
            setShowNewTaskModal(false);
            addToast(`Created ${key}`, 'success');
          }}
        />
      )}

      {showNewProjectModal && (
        <NewProjectModal
          onClose={() => setShowNewProjectModal(false)}
          onCreate={({ name, key, color, totalBudget, charter }) => {
            const id = 'p-' + Date.now();
            const newProj = {
              id, name, key, color, health: 'on-track', charter, totalBudget, nextSeq: 101,
              columns: createDefaultColumns(id), milestones: [], tasks: [], issues: [], docs: [], expenses: [], meetings: [],
              repo: { name: `flowboard-corp/${key.toLowerCase()}`, branch: 'main', cloneUrl: `git@github.com:flowboard-corp/${key.toLowerCase()}.git`, ciStatus: 'Passing', lastBuildTime: 'Never', prs: [], commits: [], deployments: [] },
              automations: []
            };
            setData(prev => ({
              ...prev,
              projects: [...prev.projects, newProj],
              users: prev.users.map(u => u.id === currentUser.id ? { ...u, projectIds: [...(u.projectIds || []), id] } : u)
            }));
            setActiveProjectId(id);
            setNavMode('project');
            setProjectTab('overview');
            setShowNewProjectModal(false);
            addToast(`Created project "${name}"`, 'success');
          }}
        />
      )}

      {showNewIssueModal && activeProject && (
        <NewIssueModal
          users={data.users}
          tasks={activeProject.tasks}
          onClose={() => setShowNewIssueModal(false)}
          onCreate={(iss) => {
            const prefix = iss.type === 'Risk' ? 'RSK' : 'ISS';
            const num = 100 + activeProject.issues.length + 1;
            updateProject(activeProject.id, p => ({
              ...p,
              issues: [{ id: 'iss-' + Date.now(), key: `${prefix}-${num}`, status: 'Open', ...iss }, ...p.issues]
            }));
            setShowNewIssueModal(false);
            addToast(`Logged ${prefix}-${num}`, 'success');
          }}
        />
      )}

      {showNewExpenseModal && activeProject && (
        <NewExpenseModal
          onClose={() => setShowNewExpenseModal(false)}
          onCreate={(exp) => {
            updateProject(activeProject.id, p => ({
              ...p,
              expenses: [{ id: 'exp-' + Date.now(), date: relDate(0), submittedBy: currentUser.id, status: perms.canApproveBudget ? 'Approved' : 'Pending', ...exp }, ...p.expenses]
            }));
            setShowNewExpenseModal(false);
            addToast('Expense logged', 'success');
          }}
        />
      )}

      {showNewRuleModal && activeProject && (
        <NewRuleModal
          onClose={() => setShowNewRuleModal(false)}
          onCreate={(rule) => {
            updateProject(activeProject.id, p => ({
              ...p,
              automations: [{ id: 'aut-' + Date.now(), enabled: true, runs: 0, ...rule }, ...p.automations]
            }));
            setShowNewRuleModal(false);
            addToast('Automation rule created', 'success');
          }}
        />
      )}

      {/* Confirmation Dialog */}
      {confirmDialog && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div onClick={() => setConfirmDialog(null)} className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs" />
          <div className="relative w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-6">
            <h3 className="text-base font-bold mb-2">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">{confirmDialog.message}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmDialog(null)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Cancel</button>
              <button onClick={() => { confirmDialog.onConfirm(); setConfirmDialog(null); }} className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700">Confirm</button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold flex items-center gap-2 ${
            t.type === 'error' ? 'bg-rose-600 text-white' : t.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
          }`}>
            {t.type === 'error' ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// HELPER UI COMPONENTS
// ============================================================================
function SidebarBtn({ active, collapsed, icon: Icon, label, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors ${
        active ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
      }`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
}

// ============================================================================
// 1. GLOBAL PORTFOLIO DASHBOARD
// ============================================================================
function PortfolioDashboard({ projects, users, auditLog, getProjectFinancials, onSelectProject }) {
  const allTasks = projects.flatMap(p => p.tasks.map(t => ({ ...t, projectName: p.name, projectId: p.id, doneColId: p.columns.find(c => c.name.toLowerCase() === 'done')?.id })));
  const completedTasks = allTasks.filter(t => t.columnId === t.doneColId).length;
  const globalPct = allTasks.length ? Math.round((completedTasks / allTasks.length) * 100) : 0;

  const totalBudget = projects.reduce((s, p) => s + p.totalBudget, 0);
  const totalSpend = projects.reduce((s, p) => s + getProjectFinancials(p).actualSpend, 0);
  const today = new Date().toISOString().split('T')[0];
  const overdueTasks = allTasks.filter(t => t.dueDate && t.dueDate < today && t.columnId !== t.doneColId);

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Active Projects</p>
          <p className="text-3xl font-bold">{projects.length}</p>
          <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1.5 font-medium">{projects.filter(p => p.health === 'on-track').length} On Track</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Global Task Completion</p>
          <div className="flex items-baseline gap-2">
            <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-400">{globalPct}%</p>
            <span className="text-xs text-slate-400">{completedTasks}/{allTasks.length} tasks</span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${globalPct}%` }} />
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Portfolio Budget vs. Spend</p>
          <p className="text-2xl font-bold">{formatCurrency(totalSpend)} <span className="text-xs font-normal text-slate-400">/ {formatCurrency(totalBudget)}</span></p>
          <p className="text-xs text-slate-400 mt-2">{totalBudget ? Math.round((totalSpend / totalBudget) * 100) : 0}% utilized across portfolio</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Overdue Alerts</p>
          <p className={`text-3xl font-bold ${overdueTasks.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'}`}>{overdueTasks.length}</p>
          <p className="text-xs text-slate-400 mt-1.5">{overdueTasks.length > 0 ? 'Needs immediate triage' : 'All milestones on schedule'}</p>
        </div>
      </div>

      {/* Projects Portfolio Grid */}
      <div>
        <h2 className="text-sm font-bold mb-3">Project Portfolio</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {projects.map(p => {
            const fin = getProjectFinancials(p);
            const doneId = p.columns.find(c => c.name.toLowerCase() === 'done')?.id;
            const pct = p.tasks.length ? Math.round((p.tasks.filter(t => t.columnId === doneId).length / p.tasks.length) * 100) : 0;
            const hMeta = HEALTH_META[p.health] || HEALTH_META['on-track'];
            return (
              <div key={p.id} onClick={() => onSelectProject(p.id)} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 shadow-xs hover:shadow-md transition-all cursor-pointer">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                    <h3 className="font-bold text-sm">{p.name}</h3>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${hMeta.badge}`}>{hMeta.label}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mb-4">{p.charter}</p>
                <div className="space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Progress</span>
                    <span className="font-semibold">{pct}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: p.color }} />
                  </div>
                  <div className="pt-2 flex justify-between text-[11px] text-slate-400">
                    <span>{p.tasks.length} tasks • {p.issues.length} issues</span>
                    <span>Burn: {fin.burnRate}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Grid: Resource Utilization & Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <h3 className="text-sm font-bold mb-4">Cross-Project Resource Utilization</h3>
          <div className="space-y-3.5">
            {users.filter(u => u.role !== 'viewer').map(u => {
              const assignedCount = allTasks.filter(t => t.assigneeId === u.id && t.columnId !== t.doneColId).length;
              const utilPct = Math.min(125, assignedCount * 28);
              const over = utilPct > 100;
              return (
                <div key={u.id} className="flex items-center gap-3">
                  <span className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>{u.initials}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-semibold truncate">{u.name} <span className="font-normal text-slate-400">({u.title})</span></span>
                      <span className={`font-semibold ${over ? 'text-rose-600' : 'text-slate-600 dark:text-slate-300'}`}>{utilPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${over ? 'bg-rose-500' : utilPct > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, utilPct)}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <h3 className="text-sm font-bold mb-4">Global Audit & Activity Log</h3>
          <div className="space-y-3">
            {auditLog.slice(0, 6).map(a => {
              const actor = users.find(u => u.id === a.userId) || users[0];
              return (
                <div key={a.id} className="flex items-start gap-3 text-xs">
                  <span className={`w-6 h-6 rounded-full ${actor.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5`}>{actor.initials}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-slate-700 dark:text-slate-200">
                      <span className="font-semibold">{actor.name}</span> {a.action} <span className="font-semibold text-indigo-600 dark:text-indigo-400">{a.target}</span>
                    </p>
                    <p className="text-[11px] text-slate-400">{a.project} • {a.time}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 2. MY WORK & WEEKLY TIMESHEETS
// ============================================================================
function MyWorkView({ projects, currentUser, onOpenTask }) {
  const myTasks = projects.flatMap(p =>
    p.tasks.filter(t => t.assigneeId === currentUser.id).map(t => ({ ...t, project: p }))
  );
  const myLogs = projects.flatMap(p =>
    p.tasks.flatMap(t => (t.timeLogs || []).filter(tl => tl.userId === currentUser.id).map(tl => ({ ...tl, taskKey: t.key, taskTitle: t.title, projectName: p.name })))
  );
  const totalLogged = myLogs.reduce((s, l) => s + l.hours, 0);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Assigned Tasks</p>
          <p className="text-3xl font-bold mt-1">{myTasks.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Logged Hours</p>
          <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">{totalLogged.toFixed(1)}h</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Weekly Capacity</p>
          <p className="text-3xl font-bold mt-1">{currentUser.weeklyCapacity}h</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 font-bold text-sm">My Assigned Tasks</div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {myTasks.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-400">No tasks assigned to you yet.</p>
          ) : myTasks.map(t => (
            <div key={t.id} onClick={() => onOpenTask(t.project.id, t.id)} className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="text-[11px] font-mono text-slate-400">{t.key}</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">{t.project.name}</span>
                </div>
                <p className="text-sm font-semibold truncate">{t.title}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${PRIORITY_META[t.priority]?.badge}`}>{PRIORITY_META[t.priority]?.label}</span>
                <span className="text-xs text-slate-400">{formatDateShort(t.dueDate)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 3. TEAM & RBAC PERMISSIONS MATRIX
// ============================================================================
function TeamPermissionsView({ users, projects, canManage, onUpdateUserRole, onToggleUserProject }) {
  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold">User Roles & Project Access Matrix</h2>
            <p className="text-xs text-slate-500">Control workspace roles and per-project visibility. {!canManage && '(Read-only for PM)'}</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold uppercase text-slate-500">
                <th className="px-5 py-3">Member</th>
                <th className="px-5 py-3">Role</th>
                <th className="px-5 py-3">Rate / Cap</th>
                {projects.map(p => <th key={p.id} className="px-4 py-3 text-center">{p.key}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {users.map(u => (
                <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center`}>{u.initials}</span>
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
                        <p className="text-[11px] text-slate-400">{u.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <select
                      disabled={!canManage}
                      value={u.role}
                      onChange={e => onUpdateUserRole(u.id, e.target.value)}
                      className="text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none disabled:opacity-60"
                    >
                      {Object.values(ROLES).map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                    </select>
                  </td>
                  <td className="px-5 py-3.5 text-slate-500">${u.hourlyRate}/hr • {u.weeklyCapacity}h</td>
                  {projects.map(p => {
                    const hasAccess = u.role === 'admin' || (u.projectIds || []).includes(p.id);
                    return (
                      <td key={p.id} className="px-4 py-3.5 text-center">
                        <input
                          type="checkbox"
                          checked={hasAccess}
                          disabled={!canManage || u.role === 'admin'}
                          onChange={() => onToggleUserProject(u.id, p.id)}
                          className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer disabled:opacity-50"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 1: OVERVIEW
// ============================================================================
function ProjectOverviewTab({ project, users, financials, perms, onToggleMilestone }) {
  const doneColId = project.columns.find(c => c.name.toLowerCase() === 'done')?.id;
  const doneCount = project.tasks.filter(t => t.columnId === doneColId).length;
  const pct = project.tasks.length ? Math.round((doneCount / project.tasks.length) * 100) : 0;
  const openIssues = project.issues.filter(i => i.status !== 'Resolved').length;
  const nextMilestone = project.milestones.find(m => !m.completed);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800">
        <h2 className="text-sm font-bold mb-2">Project Charter</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{project.charter}</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Completion</p>
          <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">{pct}%</p>
          <p className="text-xs text-slate-400 mt-1">{doneCount} of {project.tasks.length} tasks done</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Open Issues & Risks</p>
          <p className="text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1">{openIssues}</p>
          <p className="text-xs text-slate-400 mt-1">{project.issues.length} total logged</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Budget Utilized</p>
          <p className="text-3xl font-bold mt-1">{perms.canViewBudget ? `${financials.burnRate}%` : '—'}</p>
          <p className="text-xs text-slate-400 mt-1">{perms.canViewBudget ? `${formatCurrency(financials.actualSpend)} spent` : 'Restricted'}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Next Milestone</p>
          <p className="text-sm font-bold mt-2 truncate">{nextMilestone ? nextMilestone.title : 'All Completed'}</p>
          <p className="text-xs text-slate-400 mt-1">{nextMilestone ? `Due ${formatDateShort(nextMilestone.dueDate)}` : 'Great work!'}</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800">
        <h3 className="text-sm font-bold mb-4">Project Milestones</h3>
        <div className="space-y-2.5">
          {project.milestones.map(m => (
            <label key={m.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <div className="flex items-center gap-3">
                <input type="checkbox" checked={m.completed} onChange={() => onToggleMilestone(m.id)} className="w-4 h-4 rounded text-indigo-600" />
                <span className={`text-sm font-medium ${m.completed ? 'line-through text-slate-400' : ''}`}>{m.title}</span>
              </div>
              <span className="text-xs text-slate-400">{formatDateShort(m.dueDate)}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 2: BOARD & TASKS (KANBAN + LIST)
// ============================================================================
function ProjectBoardTab({
  project, users, perms, boardSubView, setBoardSubView,
  searchQuery, setSearchQuery, priorityFilter, setPriorityFilter, assigneeFilter, setAssigneeFilter,
  onOpenTask, onNewTask, onMoveTask
}) {
  const [draggedId, setDraggedId] = useState(null);

  const filteredTasks = project.tasks.filter(t => {
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!t.title.toLowerCase().includes(q) && !t.key.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="h-full flex flex-col">
      {/* Toolbar */}
      <div className="px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/60 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-indigo-500 w-44"
            />
          </div>
          <select value={priorityFilter} onChange={e => setPriorityFilter(e.target.value)} className="text-xs py-1.5 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none">
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select value={assigneeFilter} onChange={e => setAssigneeFilter(e.target.value)} className="text-xs py-1.5 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none">
            <option value="all">All Assignees</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>

        <div className="flex items-center bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg">
          <button onClick={() => setBoardSubView('kanban')} className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${boardSubView === 'kanban' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600 dark:text-indigo-400' : 'text-slate-500'}`}>
            <Kanban className="w-3.5 h-3.5" /> Board
          </button>
          <button onClick={() => setBoardSubView('list')} className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${boardSubView === 'list' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600 dark:text-indigo-400' : 'text-slate-500'}`}>
            <List className="w-3.5 h-3.5" /> List
          </button>
        </div>
      </div>

      {/* Kanban Columns */}
      {boardSubView === 'kanban' ? (
        <div className="flex-1 overflow-x-auto p-4 lg:p-6 flex items-start gap-4">
          {project.columns.map(col => {
            const colTasks = filteredTasks.filter(t => t.columnId === col.id);
            const totalInCol = project.tasks.filter(t => t.columnId === col.id).length;
            const wipExceeded = col.wipLimit > 0 && totalInCol > col.wipLimit;

            return (
              <div
                key={col.id}
                onDragOver={e => e.preventDefault()}
                onDrop={() => { if (draggedId) onMoveTask(draggedId, col.id); setDraggedId(null); }}
                className="w-76 shrink-0 flex flex-col max-h-full bg-slate-100/80 dark:bg-slate-900/60 rounded-2xl border border-slate-200/70 dark:border-slate-800"
              >
                <div className="px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">{col.name}</h3>
                    <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${wipExceeded ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300' : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                      {col.wipLimit > 0 ? `${totalInCol}/${col.wipLimit}` : totalInCol}
                    </span>
                  </div>
                  {perms.canEditTasks && (
                    <button onClick={() => onNewTask(col.id)} className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-800">
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-2.5 min-h-[100px]">
                  {colTasks.map(task => {
                    const assignee = users.find(u => u.id === task.assigneeId) || users[0];
                    const pMeta = PRIORITY_META[task.priority] || PRIORITY_META.medium;
                    const subs = task.subtasks || [];
                    const subsDone = subs.filter(s => s.done).length;
                    return (
                      <div
                        key={task.id}
                        draggable={perms.canDragTasks}
                        onDragStart={() => setDraggedId(task.id)}
                        onClick={() => onOpenTask(task.id)}
                        className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 shadow-xs hover:shadow-md transition-all cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-[11px] font-mono text-slate-400">{task.key}</span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${pMeta.badge}`}>{pMeta.label}</span>
                        </div>
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug mb-2.5">{task.title}</h4>
                        <div className="flex flex-wrap gap-1 mb-2.5">
                          {(task.tags || []).map(tag => (
                            <span key={tag} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">{tag}</span>
                          ))}
                          {(task.blockedBy || []).length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[10px] font-semibold text-rose-600 dark:text-rose-300 flex items-center gap-0.5">
                              <Link2 className="w-2.5 h-2.5" /> Blocked
                            </span>
                          )}
                        </div>
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                          <div className="flex items-center gap-2">
                            <span>{formatDateShort(task.dueDate)}</span>
                            {subs.length > 0 && <span>✓ {subsDone}/{subs.length}</span>}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {task.storyPoints > 0 && <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{task.storyPoints}pt</span>}
                            <span title={assignee.name} className={`w-6 h-6 rounded-full ${assignee.color} text-white text-[10px] font-bold flex items-center justify-center`}>{assignee.initials}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-4 lg:p-6 overflow-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                  <th className="px-4 py-3">Key</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTasks.map(t => {
                  const col = project.columns.find(c => c.id === t.columnId);
                  const u = users.find(x => x.id === t.assigneeId) || users[0];
                  return (
                    <tr key={t.id} onClick={() => onOpenTask(t.id)} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer">
                      <td className="px-4 py-3 font-mono text-slate-400">{t.key}</td>
                      <td className="px-4 py-3 font-semibold">{t.title}</td>
                      <td className="px-4 py-3">{col?.name}</td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${PRIORITY_META[t.priority]?.badge}`}>{PRIORITY_META[t.priority]?.label}</span></td>
                      <td className="px-4 py-3">{u.name}</td>
                      <td className="px-4 py-3 text-slate-400">{formatDateShort(t.dueDate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// PROJECT TAB 3: TIMELINE (GANTT VIEW)
// ============================================================================
function ProjectTimelineTab({ project, users, onOpenTask }) {
  const daysRange = 30;
  const startBase = new Date();
  startBase.setDate(startBase.getDate() - 10);

  const getOffsetPct = (dateStr) => {
    if (!dateStr) return 30;
    const d = new Date(dateStr);
    const diff = (d - startBase) / (1000 * 60 * 60 * 24);
    return Math.max(0, Math.min(95, (diff / daysRange) * 100));
  };

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold">Interactive Project Timeline (30-Day Window)</h2>
          <span className="text-xs text-slate-400">Click any task bar to inspect details</span>
        </div>
        <div className="p-6 space-y-4 overflow-x-auto">
          {/* Milestones Row */}
          {project.milestones.map(m => {
            const left = getOffsetPct(m.dueDate);
            return (
              <div key={m.id} className="flex items-center gap-4">
                <div className="w-52 shrink-0 text-xs font-semibold truncate flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
                  <Flag className="w-3.5 h-3.5 shrink-0" /> {m.title}
                </div>
                <div className="flex-1 h-7 bg-slate-50 dark:bg-slate-800/40 rounded-lg relative min-w-[400px]">
                  <div style={{ left: `${left}%` }} title={`Milestone: ${m.dueDate}`} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rotate-45 bg-amber-500 border-2 border-white dark:border-slate-900 shadow-xs" />
                </div>
              </div>
            );
          })}

          {/* Tasks Rows */}
          {project.tasks.map(t => {
            const left = getOffsetPct(t.startDate || relDate(-2));
            const right = getOffsetPct(t.dueDate || relDate(4));
            const width = Math.max(8, right - left);
            const u = users.find(x => x.id === t.assigneeId) || users[0];
            return (
              <div key={t.id} className="flex items-center gap-4">
                <div className="w-52 shrink-0 text-xs truncate">
                  <span className="font-mono text-slate-400 mr-1.5">{t.key}</span>
                  <span className="font-medium">{t.title}</span>
                </div>
                <div className="flex-1 h-8 bg-slate-50 dark:bg-slate-800/40 rounded-lg relative min-w-[400px]">
                  <button
                    onClick={() => onOpenTask(t.id)}
                    style={{ left: `${left}%`, width: `${width}%`, backgroundColor: project.color }}
                    className="absolute top-1 bottom-1 rounded-lg px-2 flex items-center justify-between text-[10px] font-semibold text-white shadow-xs hover:brightness-110 transition-all overflow-hidden"
                  >
                    <span className="truncate">{t.title}</span>
                    <span className="ml-1 opacity-80 shrink-0">{u.initials}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 4: ISSUES & RISKS
// ============================================================================
function ProjectIssuesTab({ project, users, perms, onNewIssue, onUpdateStatus }) {
  const [filterType, setFilterType] = useState('All');
  const items = project.issues.filter(i => filterType === 'All' || i.type === filterType);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {['All', 'Bug', 'Risk', 'Security', 'Blocker'].map(t => (
            <button key={t} onClick={() => setFilterType(t)} className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${filterType === t ? 'bg-indigo-600 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'}`}>
              {t}
            </button>
          ))}
        </div>
        {perms.canManageIssues && (
          <button onClick={onNewIssue} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700">
            <Plus className="w-3.5 h-3.5" /> Report Issue / Risk
          </button>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {items.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">No issues or risks logged.</p>
          ) : items.map(i => {
            const u = users.find(x => x.id === i.assigneeId) || users[0];
            return (
              <div key={i.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-slate-500">{i.key}</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${i.type === 'Risk' ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'}`}>{i.type}</span>
                    <span className="text-[11px] font-semibold capitalize text-slate-500">Severity: {i.severity}</span>
                    {i.linkedTaskKey && <span className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400">#{i.linkedTaskKey}</span>}
                  </div>
                  <h4 className="text-sm font-bold">{i.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{i.notes}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs text-slate-500">{u.name}</span>
                  <select
                    disabled={!perms.canManageIssues}
                    value={i.status}
                    onChange={e => onUpdateStatus(i.id, e.target.value)}
                    className="text-xs font-semibold bg-slate-100 dark:bg-slate-800 rounded-lg px-2.5 py-1.5 outline-none"
                  >
                    <option>Open</option>
                    <option>Investigating</option>
                    <option>Mitigated</option>
                    <option>Resolved</option>
                  </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 5: DOCUMENTATION (WIKI)
// ============================================================================
function ProjectDocsTab({ project, users, currentUser, perms, onSaveDoc }) {
  const [selectedId, setSelectedId] = useState(project.docs[0]?.id || null);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState('Architecture');
  const [draftContent, setDraftContent] = useState('');

  const activeDoc = project.docs.find(d => d.id === selectedId) || project.docs[0];

  const startNewDoc = () => {
    setSelectedId(null);
    setDraftTitle('Untitled Specification');
    setDraftCategory('Architecture');
    setDraftContent('# Overview\n\nWrite your documentation here...');
    setEditing(true);
  };

  const startEditDoc = (doc) => {
    setDraftTitle(doc.title);
    setDraftCategory(doc.category);
    setDraftContent(doc.content);
    setEditing(true);
  };

  const handleSave = () => {
    if (!draftTitle.trim()) return;
    const id = activeDoc && selectedId ? activeDoc.id : 'd-' + Date.now();
    const version = activeDoc && selectedId ? `v${(parseFloat(activeDoc.version.replace('v','')) + 0.1).toFixed(1)}` : 'v1.0';
    onSaveDoc({ id, title: draftTitle, category: draftCategory, version, authorId: currentUser.id, updatedAt: 'Just now', content: draftContent });
    setSelectedId(id);
    setEditing(false);
  };

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-4 gap-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Knowledge Base</h3>
          {perms.canEditDocs && (
            <button onClick={startNewDoc} className="p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100">
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="space-y-1">
          {project.docs.map(d => (
            <button
              key={d.id}
              onClick={() => { setSelectedId(d.id); setEditing(false); }}
              className={`w-full text-left p-2.5 rounded-xl text-xs transition-colors ${activeDoc?.id === d.id && !editing ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-semibold' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
            >
              <p className="truncate">{d.title}</p>
              <p className="text-[10px] text-slate-400 mt-0.5">{d.category} • {d.version}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="lg:col-span-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        {editing ? (
          <div className="space-y-4">
            <div className="flex gap-3">
              <input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} className="flex-1 text-lg font-bold bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 outline-none" />
              <select value={draftCategory} onChange={e => setDraftCategory(e.target.value)} className="text-xs bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 outline-none">
                <option>Architecture</option><option>API Specs</option><option>Onboarding</option><option>SOPs</option><option>Design</option>
              </select>
            </div>
            <textarea rows={12} value={draftContent} onChange={e => setDraftContent(e.target.value)} className="w-full text-sm font-mono bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 outline-none" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(false)} className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Cancel</button>
              <button onClick={handleSave} className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700">Save Document</button>
            </div>
          </div>
        ) : activeDoc ? (
          <div>
            <div className="flex items-start justify-between gap-4 pb-4 mb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">{activeDoc.category}</span>
                  <span className="text-xs font-mono text-slate-400">{activeDoc.version}</span>
                </div>
                <h2 className="text-xl font-bold">{activeDoc.title}</h2>
                <p className="text-xs text-slate-400 mt-1">Updated {activeDoc.updatedAt} by {users.find(u => u.id === activeDoc.authorId)?.name}</p>
              </div>
              {perms.canEditDocs && (
                <button onClick={() => startEditDoc(activeDoc)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700">
                  <Edit3 className="w-3.5 h-3.5" /> Edit
                </button>
              )}
            </div>
            <div className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {activeDoc.content}
            </div>
          </div>
        ) : (
          <p className="text-center py-12 text-xs text-slate-400">Select or create a document.</p>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 6: RESOURCES & TIME
// ============================================================================
function ProjectResourcesTab({ project, users }) {
  const logs = project.tasks.flatMap(t => (t.timeLogs || []).map(tl => ({ ...tl, taskKey: t.key, taskTitle: t.title })));

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <h3 className="text-sm font-bold mb-4">Project Team & Capacity Allocation</h3>
        <div className="space-y-4">
          {users.filter(u => u.role !== 'viewer').map(u => {
            const hrs = logs.filter(l => l.userId === u.id).reduce((s, l) => s + l.hours, 0);
            const pct = Math.round((hrs / u.weeklyCapacity) * 100);
            return (
              <div key={u.id} className="flex items-center gap-4">
                <span className={`w-9 h-9 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>{u.initials}</span>
                <div className="flex-1">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-semibold">{u.name} <span className="text-slate-400 font-normal">• ${u.hourlyRate}/hr</span></span>
                    <span className={`font-bold ${pct > 100 ? 'text-rose-600' : ''}`}>{hrs.toFixed(1)}h / {u.weeklyCapacity}h ({pct}%)</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${pct > 100 ? 'bg-rose-500' : 'bg-indigo-500'}`} style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 font-bold text-sm">Timesheet Log</div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {logs.length === 0 ? <p className="p-6 text-center text-slate-400">No time logged yet.</p> : logs.map(l => {
            const u = users.find(x => x.id === l.userId) || users[0];
            return (
              <div key={l.id} className="px-6 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-2">{l.taskKey}</span>
                  <span className="font-semibold">{l.taskTitle}</span>
                  <p className="text-slate-400 mt-0.5">{u.name} • {l.note}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold">{l.hours}h</p>
                  <p className="text-slate-400">{formatDateShort(l.date)}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 7: BUDGET & FINANCIALS
// ============================================================================
function ProjectBudgetTab({ project, users, financials, perms, onAddExpense, onExpenseDecision }) {
  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Total Budget</p>
          <p className="text-2xl font-bold mt-1">{formatCurrency(project.totalBudget)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Actual Spend (Labor + Exp)</p>
          <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">{formatCurrency(financials.actualSpend)}</p>
          <p className="text-[11px] text-slate-400 mt-1">Labor: {formatCurrency(financials.laborSpend)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Remaining</p>
          <p className={`text-2xl font-bold mt-1 ${financials.remaining < 0 ? 'text-rose-600' : 'text-emerald-600 dark:text-emerald-400'}`}>{formatCurrency(financials.remaining)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Burn Rate</p>
          <p className={`text-2xl font-bold mt-1 ${financials.burnRate > 85 ? 'text-rose-600' : ''}`}>{financials.burnRate}%</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">Expense Ledger</h3>
          {perms.canAddExpense && (
            <button onClick={onAddExpense} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700">
              <Plus className="w-3.5 h-3.5" /> Add Expense
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {project.expenses.map(e => (
            <div key={e.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-bold text-sm">{e.title}</p>
                <p className="text-slate-400">{e.category} • {formatDateShort(e.date)} • By {users.find(u => u.id === e.submittedBy)?.name}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-bold text-sm">{formatCurrency(e.amount)}</span>
                <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${e.status === 'Approved' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : e.status === 'Rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'}`}>
                  {e.status}
                </span>
                {e.status === 'Pending' && perms.canApproveBudget && (
                  <div className="flex gap-1">
                    <button onClick={() => onExpenseDecision(e.id, 'Approved')} className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold hover:bg-emerald-700">Approve</button>
                    <button onClick={() => onExpenseDecision(e.id, 'Rejected')} className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700">Reject</button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 8: MEETINGS & RECORDINGS
// ============================================================================
function ProjectMeetingsTab({ project, users, perms, onConvertActionItem }) {
  const [selectedId, setSelectedId] = useState(project.meetings[0]?.id || null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(28);
  const [speed, setSpeed] = useState(1);

  const activeMeeting = project.meetings.find(m => m.id === selectedId) || project.meetings[0];

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setProgress(p => (p >= 100 ? 0 : p + 1)), 500 / speed);
    return () => clearInterval(t);
  }, [playing, speed]);

  if (!activeMeeting) {
    return <div className="p-12 text-center text-xs text-slate-400">No meetings recorded for this project yet.</div>;
  }

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="space-y-2.5">
        {project.meetings.map(m => (
          <button
            key={m.id}
            onClick={() => { setSelectedId(m.id); setPlaying(false); setProgress(0); }}
            className={`w-full text-left p-4 rounded-2xl border transition-all ${activeMeeting.id === m.id ? 'bg-white dark:bg-slate-900 border-indigo-500 shadow-sm' : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800'}`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${m.status === 'Recorded' ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300' : 'bg-amber-50 text-amber-600'}`}>{m.status}</span>
              <span className="text-[11px] text-slate-400">{formatDateShort(m.date)}</span>
            </div>
            <h4 className="text-sm font-bold">{m.title}</h4>
            <p className="text-xs text-slate-400 mt-1">Duration: {m.duration} • {m.attendees.length} attendees</p>
          </button>
        ))}
      </div>

      <div className="lg:col-span-2 space-y-5">
        {/* Simulated Recording Player */}
        <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold">{activeMeeting.title}</h3>
              <p className="text-xs text-slate-400">Recorded {formatDateShort(activeMeeting.date)} • {activeMeeting.duration}</p>
            </div>
            <button onClick={() => setSpeed(s => s === 1 ? 1.5 : s === 1.5 ? 2 : 1)} className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono font-bold">
              {speed}x
            </button>
          </div>

          {/* Visual Waveform */}
          <div className="h-14 flex items-center gap-1 mb-4 cursor-pointer" onClick={e => {
            const rect = e.currentTarget.getBoundingClientRect();
            setProgress(Math.round(((e.clientX - rect.left) / rect.width) * 100));
          }}>
            {Array.from({ length: 48 }).map((_, idx) => {
              const barPct = (idx / 48) * 100;
              const h = 25 + ((idx * 17) % 70);
              return (
                <div key={idx} style={{ height: `${h}%` }} className={`flex-1 rounded-full transition-colors ${barPct <= progress ? 'bg-indigo-400' : 'bg-slate-700'}`} />
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-4">
            <button onClick={() => setPlaying(p => !p)} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold">
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {playing ? 'Pause' : 'Play Recording'}
            </button>
            <div className="flex flex-wrap gap-1.5">
              {activeMeeting.chapters.map((ch, idx) => (
                <button key={idx} onClick={() => setProgress(ch.pct)} className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px]">
                  <span className="font-mono text-indigo-300 mr-1">{ch.time}</span>{ch.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Transcript & Action Items */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Meeting Minutes / Transcript</h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">{activeMeeting.transcript}</p>
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">Action Items</h4>
            <div className="space-y-2">
              {activeMeeting.actionItems.map(ai => (
                <div key={ai.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3">
                  <span className="text-xs font-medium">{ai.text}</span>
                  {ai.converted ? (
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0"><CheckCircle2 className="w-3.5 h-3.5" /> On Board</span>
                  ) : (
                    <button
                      disabled={!perms.canConvertActionItems}
                      onClick={() => onConvertActionItem(activeMeeting.id, ai)}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-[11px] font-semibold shrink-0"
                    >
                      Convert to Kanban Task
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 9: REPOSITORY & DEVOPS
// ============================================================================
function ProjectRepoTab({ project, users, perms, onTriggerBuild, onAddPR }) {
  const [prTitle, setPrTitle] = useState('');
  const [prBranch, setPrBranch] = useState('feat/new-update');
  const [copied, setCopied] = useState(false);
  const { repo } = project;

  const copyClone = () => {
    navigator.clipboard?.writeText(repo.cloneUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      {/* Repo Header */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center"><GitBranch className="w-5 h-5" /></div>
          <div>
            <h3 className="text-sm font-bold font-mono">{repo.name}</h3>
            <p className="text-xs text-slate-400">Default branch: <span className="font-mono">{repo.branch}</span> • Last build: {repo.lastBuildTime}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${repo.ciStatus === 'Passing' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-amber-50 text-amber-700'}`}>
            CI/CD: {repo.ciStatus}
          </span>
          <button onClick={copyClone} className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-medium flex items-center gap-1.5">
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />} Clone
          </button>
          <button onClick={onTriggerBuild} className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
            Trigger Build
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pull Requests */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
          <h4 className="text-sm font-bold flex items-center gap-2"><GitPullRequest className="w-4 h-4 text-indigo-500" /> Pull Requests</h4>
          <form onSubmit={e => { e.preventDefault(); if (prTitle.trim()) { onAddPR(prTitle, prBranch, project.tasks[0]?.key || ''); setPrTitle(''); } }} className="flex gap-2">
            <input value={prTitle} onChange={e => setPrTitle(e.target.value)} placeholder="Open simulated PR title..." className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold">Open PR</button>
          </form>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {repo.prs.map(pr => (
              <div key={pr.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold"><span className="text-slate-400 font-mono mr-1.5">#{pr.number}</span>{pr.title}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">{pr.branch} • {users.find(u => u.id === pr.authorId)?.name} {pr.linkedTask && `• Linked ${pr.linkedTask}`}</p>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${pr.status === 'Merged' ? 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'}`}>{pr.status}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Deployments & Commits */}
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h4 className="text-sm font-bold flex items-center gap-2 mb-3"><Rocket className="w-4 h-4 text-emerald-500" /> Deployments</h4>
            <div className="space-y-2.5 text-xs">
              {repo.deployments.map((d, i) => (
                <div key={i} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50">
                  <div>
                    <p className="font-bold">{d.env}</p>
                    <p className="text-[11px] font-mono text-slate-400">{d.version}</p>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{d.status}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h4 className="text-sm font-bold flex items-center gap-2 mb-3"><GitCommit className="w-4 h-4 text-slate-400" /> Recent Commits</h4>
            <div className="space-y-2.5 text-xs">
              {repo.commits.map(c => (
                <div key={c.id}>
                  <p className="font-medium truncate">{c.message}</p>
                  <p className="text-[10px] text-slate-400 font-mono">{c.hash} • {c.time}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PROJECT TAB 10: AUTOMATIONS
// ============================================================================
function ProjectAutomationsTab({ project, onToggleRule, onNewRule }) {
  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold">Workflow Automations</h2>
          <p className="text-xs text-slate-500">No-code rules that run automatically on board events.</p>
        </div>
        <button onClick={onNewRule} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700">
          <Plus className="w-3.5 h-3.5" /> Create Rule
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {project.automations.map(a => (
          <div key={a.id} className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-bold flex items-center gap-1.5"><Zap className="w-4 h-4 text-amber-500" /> {a.name}</h3>
                <button onClick={() => onToggleRule(a.id)} className={`w-10 h-5 rounded-full transition-colors p-0.5 ${a.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'}`}>
                  <div className={`w-4 h-4 rounded-full bg-white transition-transform ${a.enabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>
              <p className="text-xs text-slate-500"><span className="font-semibold text-slate-700 dark:text-slate-300">IF:</span> {a.trigger}</p>
              <p className="text-xs text-slate-500 mt-1"><span className="font-semibold text-slate-700 dark:text-slate-300">THEN:</span> {a.action}</p>
            </div>
            <p className="text-[11px] text-slate-400">Executed {a.runs} times</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// TASK DETAIL DRAWER (WITH TIME TRACKER, DEPENDENCIES, SUBTASKS & COMMENTS)
// ============================================================================
function TaskDetailDrawer({ project, task, users, currentUser, perms, activeTimer, onStartTimer, onStopTimer, onClose, onUpdateTask, onDeleteTask, addToast }) {
  const [newSub, setNewSub] = useState('');
  const [newComment, setNewComment] = useState('');
  const [manualHours, setManualHours] = useState('');

  if (!task) return null;
  const isTrackingThis = activeTimer?.taskId === task.id;
  const totalLogged = (task.timeLogs || []).reduce((s, l) => s + l.hours, 0);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div onClick={onClose} className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs" />
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold">{task.key}</span>
            {!perms.canEditTasks && <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700">Read-Only</span>}
          </div>
          <div className="flex items-center gap-1.5">
            {perms.canEditTasks && (
              <button onClick={() => onDeleteTask(task.id)} className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"><Trash2 className="w-4 h-4" /></button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <input
            disabled={!perms.canEditTasks}
            value={task.title}
            onChange={e => onUpdateTask({ ...task, title: e.target.value })}
            className="w-full text-xl font-bold bg-transparent outline-none disabled:opacity-80"
          />

          {/* Properties */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200/60 dark:border-slate-800 text-xs">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Status</label>
              <select disabled={!perms.canEditTasks} value={task.columnId} onChange={e => onUpdateTask({ ...task, columnId: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5">
                {project.columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Priority</label>
              <select disabled={!perms.canEditTasks} value={task.priority} onChange={e => onUpdateTask({ ...task, priority: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5">
                {Object.entries(PRIORITY_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Assignee</label>
              <select disabled={!perms.canEditTasks} value={task.assigneeId} onChange={e => onUpdateTask({ ...task, assigneeId: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5">
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Due Date</label>
              <input disabled={!perms.canEditTasks} type="date" value={task.dueDate || ''} onChange={e => onUpdateTask({ ...task, dueDate: e.target.value })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5" />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Story Points</label>
              <input disabled={!perms.canEditTasks} type="number" value={task.storyPoints || 0} onChange={e => onUpdateTask({ ...task, storyPoints: parseInt(e.target.value, 10) || 0 })} className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5" />
            </div>
          </div>

          {/* Time Tracker */}
          <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200/60 dark:border-indigo-500/20 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5"><Clock className="w-3.5 h-3.5" /> Time Tracking</p>
              <p className="text-[11px] text-indigo-600 dark:text-indigo-300">Total logged: <strong>{totalLogged.toFixed(2)}h</strong></p>
            </div>
            {perms.canLogTime && (
              <div className="flex items-center gap-2">
                {isTrackingThis ? (
                  <button onClick={onStopTimer} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold flex items-center gap-1"><Square className="w-3 h-3 fill-current" /> Stop</button>
                ) : (
                  <button onClick={() => onStartTimer(task)} className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1"><Play className="w-3 h-3 fill-current" /> Start Timer</button>
                )}
                <form onSubmit={e => {
                  e.preventDefault();
                  const h = parseFloat(manualHours);
                  if (!h || h <= 0) return;
                  onUpdateTask({ ...task, timeLogs: [...(task.timeLogs || []), { id: 'tl-' + Date.now(), userId: currentUser.id, hours: h, date: relDate(0), note: 'Manual entry' }] });
                  setManualHours('');
                  addToast(`Logged ${h}h`, 'success');
                }} className="flex gap-1">
                  <input type="number" step="0.5" min="0.5" placeholder="+hrs" value={manualHours} onChange={e => setManualHours(e.target.value)} className="w-16 px-2 py-1 text-xs rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 outline-none" />
                  <button type="submit" className="px-2 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold">Log</button>
                </form>
              </div>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="text-xs font-bold block mb-1.5">Description</label>
            <textarea disabled={!perms.canEditTasks} rows={3} value={task.description || ''} onChange={e => onUpdateTask({ ...task, description: e.target.value })} className="w-full text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 outline-none" />
          </div>

          {/* Subtasks */}
          <div>
            <label className="text-xs font-bold block mb-2">Subtasks ({(task.subtasks || []).filter(s => s.done).length}/{(task.subtasks || []).length})</label>
            <div className="space-y-1.5 mb-2">
              {(task.subtasks || []).map(s => (
                <label key={s.id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input disabled={!perms.canEditTasks} type="checkbox" checked={s.done} onChange={() => onUpdateTask({ ...task, subtasks: task.subtasks.map(x => x.id === s.id ? { ...x, done: !x.done } : x) })} className="w-4 h-4 rounded text-indigo-600" />
                  <span className={s.done ? 'line-through text-slate-400' : ''}>{s.text}</span>
                </label>
              ))}
            </div>
            {perms.canEditTasks && (
              <form onSubmit={e => { e.preventDefault(); if (!newSub.trim()) return; onUpdateTask({ ...task, subtasks: [...(task.subtasks || []), { id: 's-' + Date.now(), text: newSub, done: false }] }); setNewSub(''); }} className="flex gap-2">
                <input value={newSub} onChange={e => setNewSub(e.target.value)} placeholder="Add subtask..." className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold">Add</button>
              </form>
            )}
          </div>

          {/* Comments (Allowed for all roles including Viewers) */}
          <div>
            <label className="text-xs font-bold block mb-2">Comments ({(task.comments || []).length})</label>
            <div className="space-y-2.5 mb-3">
              {(task.comments || []).map(c => {
                const author = users.find(u => u.id === c.authorId) || users[0];
                return (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">{author.name}</span>
                      <span className="text-slate-400">{c.createdAt}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{c.text}</p>
                  </div>
                );
              })}
            </div>
            <form onSubmit={e => { e.preventDefault(); if (!newComment.trim()) return; onUpdateTask({ ...task, comments: [...(task.comments || []), { id: 'c-' + Date.now(), authorId: currentUser.id, text: newComment, createdAt: 'Just now' }] }); setNewComment(''); }} className="flex gap-2">
              <input value={newComment} onChange={e => setNewComment(e.target.value)} placeholder="Write a comment..." className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
              <button type="submit" className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">Post</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// CREATION MODALS
// ============================================================================
function ModalShell({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={onClose} className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs" />
      <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-bold">{title}</h3>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

function NewTaskModal({ project, users, defaultCol, onClose, onCreate }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState(defaultCol || project.columns[0].id);
  const [priority, setPriority] = useState('medium');
  const [assigneeId, setAssigneeId] = useState(users[0].id);
  const [dueDate, setDueDate] = useState(relDate(5));
  const [storyPoints, setStoryPoints] = useState(3);

  return (
    <ModalShell title="Create New Task" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (title.trim()) onCreate({ title, description, columnId, priority, assigneeId, startDate: relDate(0), dueDate, storyPoints, tags: [] }); }} className="space-y-3 text-xs">
        <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="Task title *" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <textarea rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="Description..." className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="grid grid-cols-2 gap-2">
          <select value={columnId} onChange={e => setColumnId(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {project.columns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={priority} onChange={e => setPriority(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
          <select value={assigneeId} onChange={e => setAssigneeId(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold">Create Task</button>
        </div>
      </form>
    </ModalShell>
  );
}

function NewProjectModal({ onClose, onCreate }) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [totalBudget, setTotalBudget] = useState(100000);
  const [charter, setCharter] = useState('');

  return (
    <ModalShell title="Create New Project" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (name.trim()) onCreate({ name, key: (key || 'PRJ').toUpperCase(), color: '#6366f1', totalBudget: Number(totalBudget) || 50000, charter }); }} className="space-y-3 text-xs">
        <input required value={name} onChange={e => setName(e.target.value)} placeholder="Project Name *" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="grid grid-cols-2 gap-2">
          <input required maxLength={4} value={key} onChange={e => setKey(e.target.value)} placeholder="Key (e.g. CRM)" className="px-3 py-2 uppercase rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
          <input type="number" value={totalBudget} onChange={e => setTotalBudget(e.target.value)} placeholder="Budget ($)" className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        </div>
        <textarea rows={2} value={charter} onChange={e => setCharter(e.target.value)} placeholder="Project charter / scope..." className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold">Create Project</button>
        </div>
      </form>
    </ModalShell>
  );
}

function NewIssueModal({ users, tasks, onClose, onCreate }) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState('Bug');
  const [severity, setSeverity] = useState('high');
  const [assigneeId, setAssigneeId] = useState(users[0].id);
  const [linkedTaskKey, setLinkedTaskKey] = useState(tasks[0]?.key || '');
  const [notes, setNotes] = useState('');

  return (
    <ModalShell title="Report Issue or Risk" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (title.trim()) onCreate({ title, type, severity, assigneeId, linkedTaskKey, notes }); }} className="space-y-3 text-xs">
        <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="Issue / Risk title *" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="grid grid-cols-2 gap-2">
          <select value={type} onChange={e => setType(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option>Bug</option><option>Risk</option><option>Security</option><option>Blocker</option>
          </select>
          <select value={severity} onChange={e => setSeverity(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option value="critical">Critical</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
          </select>
        </div>
        <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Reproduction steps or mitigation plan..." className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 text-white font-semibold">Log Item</button>
        </div>
      </form>
    </ModalShell>
  );
}

function NewExpenseModal({ onClose, onCreate }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Cloud/Infrastructure');
  const [amount, setAmount] = useState('');

  return (
    <ModalShell title="Log Project Expense" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (title.trim() && Number(amount) > 0) onCreate({ title, category, amount: Number(amount) }); }} className="space-y-3 text-xs">
        <input required value={title} onChange={e => setTitle(e.target.value)} placeholder="Expense description *" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="grid grid-cols-2 gap-2">
          <select value={category} onChange={e => setCategory(e.target.value)} className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <option>Engineering</option><option>Cloud/Infrastructure</option><option>Design</option><option>Software Licenses</option><option>Contingency</option>
          </select>
          <input required type="number" min="1" value={amount} onChange={e => setAmount(e.target.value)} placeholder="Amount ($)" className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold">Submit Expense</button>
        </div>
      </form>
    </ModalShell>
  );
}

function NewRuleModal({ onClose, onCreate }) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('When Task moves to In Review');
  const [action, setAction] = useState('Notify Project Manager');

  return (
    <ModalShell title="Create Automation Rule" onClose={onClose}>
      <form onSubmit={e => { e.preventDefault(); if (name.trim()) onCreate({ name, trigger, action }); }} className="space-y-3 text-xs">
        <input required value={name} onChange={e => setName(e.target.value)} placeholder="Rule name *" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <input value={trigger} onChange={e => setTrigger(e.target.value)} placeholder="Trigger (IF...)" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <input value={action} onChange={e => setAction(e.target.value)} placeholder="Action (THEN...)" className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none" />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold">Save Rule</button>
        </div>
      </form>
    </ModalShell>
  );
}