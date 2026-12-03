import type { HealthStatus, Permissions, PriorityId, RoleId } from '../types';

export const SCHEMA_VERSION = 4;

export const ROLES: Record<RoleId, { id: RoleId; label: string; badge: string; desc: string }> = {
  admin: {
    id: 'admin',
    label: 'Workspace Admin',
    badge: 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
    desc: 'Full workspace control: RBAC, SSO/sessions, budgets, projects, automations, and audit exports.',
  },
  pm: {
    id: 'pm',
    label: 'Project Manager',
    badge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30',
    desc: 'Manage projects, sprints, tasks, milestones, budgets, timesheet approvals, docs, and automations.',
  },
  dev: {
    id: 'dev',
    label: 'Developer / Member',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    desc: 'Execute tasks, log time, edit docs, submit expenses, report issues, and open PRs.',
  },
  viewer: {
    id: 'viewer',
    label: 'Client / Viewer',
    badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
    desc: 'Read-only access to assigned projects & comments. No rates, budgets, repo, or internal audit logs.',
  },
};

export const PRIORITY_META: Record<PriorityId, { label: string; order: number; badge: string; dot: string }> = {
  urgent: {
    label: 'Urgent',
    order: 1,
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
    dot: 'bg-rose-500',
  },
  high: {
    label: 'High',
    order: 2,
    badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
    dot: 'bg-amber-500',
  },
  medium: {
    label: 'Medium',
    order: 3,
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
    dot: 'bg-indigo-500',
  },
  low: {
    label: 'Low',
    order: 4,
    badge: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dot: 'bg-slate-400',
  },
};

export const HEALTH_META: Record<HealthStatus, { label: string; dot: string; badge: string }> = {
  'on-track': {
    label: 'On Track',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
  },
  'at-risk': {
    label: 'At Risk',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  },
  'off-track': {
    label: 'Off Track',
    dot: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 border-rose-200 dark:border-rose-500/30',
  },
};

export function getPermissions(role: RoleId): Permissions {
  return {
    canManageUsers: role === 'admin',
    canViewUsers: role === 'admin' || role === 'pm',
    canCreateProject: role === 'admin' || role === 'pm',
    canEditProject: role === 'admin' || role === 'pm',
    canDeleteProject: role === 'admin',
    canEditTasks: role !== 'viewer',
    canDeleteTask: role === 'admin' || role === 'pm',
    canDragTasks: role !== 'viewer',
    canManageSprints: role === 'admin' || role === 'pm',
    canLogTime: role !== 'viewer',
    canApproveTimesheets: role === 'admin' || role === 'pm',
    canComment: true,
    canEditDocs: role !== 'viewer',
    canManageIssues: role !== 'viewer',
    canResolveSecurityIssues: role === 'admin' || role === 'pm',
    canViewBudget: role === 'admin' || role === 'pm' || role === 'dev',
    canApproveBudget: role === 'admin' || role === 'pm',
    canAddExpense: role !== 'viewer',
    canViewRepo: role !== 'viewer',
    canManageRepo: role !== 'viewer',
    canMergePR: role === 'admin' || role === 'pm' || role === 'dev',
    canManageAutomations: role === 'admin' || role === 'pm',
    canConvertActionItems: role !== 'viewer',
    canManageMeetings: role === 'admin' || role === 'pm',
    canViewAuditLog: role === 'admin' || role === 'pm',
    canResetWorkspace: role === 'admin',
  };
}
