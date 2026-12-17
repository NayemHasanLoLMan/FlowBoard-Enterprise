import React, { useId, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  ExternalLink,
  Flag,
  Globe,
  Inbox,
  Layers,
  PackageCheck,
  Play,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { HEALTH_META } from '../../constants/rbac';
import type {
  AuditEntry,
  ClientPortalConfig,
  DeliverableStatus,
  HealthStatus,
  Objective,
  Permissions,
  Project,
  ProjectFinancials,
  ProjectTabId,
  User,
} from '../../types';
import { diffCalendarDays, formatCurrency, formatDateShort, formatRelativeTime, isOverdue, relDate } from '../../utils/dates';
import { computeObjectiveProgress } from '../../utils/delivery';
import { isDoneColumnId } from '../../utils/financials';
import { isTaskActivelyBlocked } from '../../utils/scheduling';
import type { QuickActionKind } from '../layout/Sidebar';

const DELIVERABLE_BADGE: Record<DeliverableStatus, string> = {
  pending: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  in_review: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
  approved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  rejected: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
};

interface ProjectOverviewTabProps {
  project: Project;
  users?: User[];
  auditLog?: AuditEntry[];
  financials: ProjectFinancials;
  perms: Permissions;
  onToggleMilestone: (id: string, completed: boolean) => void;
  onAddMilestone: (title: string, dueDate: string) => void;
  onDeleteMilestone: (id: string) => void;
  onUpdateHealth: (health: HealthStatus) => void;
  onCreateSprint: (payload: { name: string; goal: string; startDate: string; endDate: string }) => void;
  onUpdateSprintStatus: (sprintId: string, status: 'planned' | 'active' | 'completed') => void;
  onCreateDeliverable?: (payload: {
    name: string;
    description?: string;
    ownerId?: string;
    dueDate: string;
    requirementId?: string;
    taskId?: string;
    fileId?: string;
    evidence?: string;
  }) => Promise<void>;
  onUpdateDeliverable?: (delId: string, patch: { status?: DeliverableStatus; evidence?: string }) => Promise<void>;
  onDeleteDeliverable?: (delId: string) => void;
  onUpdatePortal?: (
    patch: Partial<Omit<ClientPortalConfig, 'token' | 'expiresAt'>> & { expiresAt?: string | null; rotateToken?: boolean }
  ) => Promise<void>;
  onTriageIntake?: (intakeId: string, decision: 'accept' | 'decline') => Promise<void>;
  onCreateObjective?: (payload: {
    title: string;
    quarter: string;
    keyResults: Array<{ title: string; current: number; target: number; unit: string }>;
  }) => Promise<boolean | void>;
  onUpdateObjective?: (objId: string, patch: Partial<Pick<Objective, 'status' | 'keyResults'>>) => Promise<void>;
  onDeleteObjective?: (objId: string) => void;
  onNavigateTab?: (tab: ProjectTabId, entityId?: string) => void;
  onOpenTask?: (taskId: string) => void;
  onQuickAction?: (action: QuickActionKind) => void;
}

export function ProjectOverviewTab({
  project,
  users = [],
  auditLog = [],
  financials,
  perms,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
  onUpdateHealth,
  onCreateSprint,
  onUpdateSprintStatus,
  onCreateDeliverable,
  onUpdateDeliverable,
  onDeleteDeliverable,
  onUpdatePortal,
  onTriageIntake,
  onCreateObjective,
  onUpdateObjective,
  onDeleteObjective,
  onNavigateTab,
  onOpenTask,
  onQuickAction,
}: ProjectOverviewTabProps) {
  const [portalCopied, setPortalCopied] = useState(false);
  const [showOkrForm, setShowOkrForm] = useState(false);
  const [okrTitle, setOkrTitle] = useState('');
  const [okrQuarter, setOkrQuarter] = useState('Q4 2026');
  const [okrKrTitle, setOkrKrTitle] = useState('');
  const [okrKrTarget, setOkrKrTarget] = useState(100);
  const [okrKrUnit, setOkrKrUnit] = useState('%');
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState(() => relDate(14));
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [showSprintForm, setShowSprintForm] = useState(false);
  const [showDeliverableForm, setShowDeliverableForm] = useState(false);
  const [sprintName, setSprintName] = useState('');
  const [sprintGoal, setSprintGoal] = useState('');
  const [sprintStart, setSprintStart] = useState(() => relDate(0));
  const [sprintEnd, setSprintEnd] = useState(() => relDate(14));

  const [delName, setDelName] = useState('');
  const [delDue, setDelDue] = useState(() => relDate(14));
  const [delOwner, setDelOwner] = useState('');
  const [delReqId, setDelReqId] = useState('');
  const [delFileId, setDelFileId] = useState('');
  const [delEvidence, setDelEvidence] = useState('');
  const [activityFilter, setActivityFilter] = useState<string>('all');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const reqMap = useMemo(() => new Map((project.requirements || []).map((r) => [r.id, r])), [project.requirements]);
  const fileMap = useMemo(() => new Map((project.files || []).map((f) => [f.id, f])), [project.files]);
  const projectActivity = useMemo(() => {
    const items = auditLog.filter((a) => a.projectId === project.id);
    if (activityFilter === 'all') return items.slice(0, 25);
    return items.filter((a) => a.category === activityFilter).slice(0, 25);
  }, [auditLog, project.id, activityFilter]);

  const healthId = useId();
  const mTitleId = useId();
  const mDueId = useId();

  const metrics = useMemo(() => {
    const todayStr = relDate(0);
    const doneTasks = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
    const openTasks = project.tasks.length - doneTasks;
    const pct = project.tasks.length ? Math.round((doneTasks / project.tasks.length) * 100) : 0;
    const overdueTasks = project.tasks.filter((t) => isOverdue(t.dueDate, isDoneColumnId(project, t.columnId)));
    const blockedTasks = project.tasks.filter(
      (t) => !isDoneColumnId(project, t.columnId) && isTaskActivelyBlocked(project, t)
    );
    const openIssues = project.issues.filter((i) => i.status !== 'Resolved').length;
    const sortedMilestones = [...project.milestones].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const nextMilestone = sortedMilestones.find((m) => !m.completed);

    const activeSprint = project.sprints.find((s) => s.status === 'active');
    const activeSprintTasks = activeSprint ? project.tasks.filter((t) => t.sprintId === activeSprint.id) : [];
    const activeSprintCommitted = activeSprintTasks.reduce((acc, t) => acc + (t.storyPoints || 0), 0);
    const activeSprintDone = activeSprintTasks
      .filter((t) => isDoneColumnId(project, t.columnId))
      .reduce((acc, t) => acc + (t.storyPoints || 0), 0);
    const activeSprintRemaining = Math.max(0, activeSprintCommitted - activeSprintDone);
    const activeSprintDaysLeft = activeSprint ? diffCalendarDays(todayStr, activeSprint.endDate) : null;

    const reqs = project.requirements || [];
    const reqApproved = reqs.filter((r) => r.status === 'approved' || r.status === 'in_sprint').length;
    const reqPending = reqs.filter((r) => r.status === 'draft' || r.status === 'in_review').length;
    const reqDone = reqs.filter((r) => r.status === 'done').length;

    const pendingReqs = reqs.filter((r) => r.status === 'in_review');
    const pendingFiles = (project.files || []).filter((f) => f.status === 'in_review');
    const pendingDeliverables = (project.deliverables || []).filter((d) => d.status === 'in_review');
    const pendingExpenses = perms.canViewBudget ? project.expenses.filter((e) => e.status === 'Pending') : [];
    const attentionCount =
      overdueTasks.length +
      blockedTasks.length +
      pendingReqs.length +
      pendingFiles.length +
      pendingDeliverables.length +
      pendingExpenses.length;

    const upcomingMeetings = [...project.meetings]
      .filter((m) => m.status === 'Upcoming' && diffCalendarDays(todayStr, m.date) >= 0)
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .slice(0, 4);

    const upcomingMilestones = sortedMilestones.filter((m) => !m.completed).slice(0, 4);
    const upcomingDeliverables = [...(project.deliverables || [])]
      .filter((d) => d.status !== 'approved')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      .slice(0, 3);

    const colDistribution = project.columns.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      count: project.tasks.filter((t) => t.columnId === c.id).length,
    }));

    const sprintVelocity = project.sprints.map((s) => {
      const sTasks = project.tasks.filter((t) => t.sprintId === s.id);
      const committed = sTasks.reduce((acc, t) => acc + (t.storyPoints || 0), 0);
      const completed = sTasks
        .filter((t) => isDoneColumnId(project, t.columnId))
        .reduce((acc, t) => acc + (t.storyPoints || 0), 0);
      return { sprint: s, committed, completed };
    });

    return {
      doneTasks,
      openTasks,
      pct,
      overdueTasks,
      blockedTasks,
      openIssues,
      sortedMilestones,
      nextMilestone,
      activeSprint,
      activeSprintCommitted,
      activeSprintRemaining,
      activeSprintDaysLeft,
      reqTotal: reqs.length,
      reqApproved,
      reqPending,
      reqDone,
      pendingReqs,
      pendingFiles,
      pendingDeliverables,
      pendingExpenses,
      attentionCount,
      upcomingMeetings,
      upcomingMilestones,
      upcomingDeliverables,
      colDistribution,
      sprintVelocity,
    };
  }, [project, perms.canViewBudget]);

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDue) return;
    onAddMilestone(newTitle.trim(), newDue);
    setNewTitle('');
  };

  const handleAddSprint = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintName.trim() || !sprintStart || !sprintEnd) return;
    onCreateSprint({ name: sprintName.trim(), goal: sprintGoal.trim(), startDate: sprintStart, endDate: sprintEnd });
    setSprintName('');
    setSprintGoal('');
    setShowSprintForm(false);
  };

  const maxVel = Math.max(10, ...metrics.sprintVelocity.map((v) => Math.max(v.committed, v.completed)));

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      {/* Project Control Panel Hero: Frosted Glass, Lighting & Big Simplistic Actions */}
      <div className="fb-glass fb-spotlight border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 space-y-5 shadow-[0_14px_40px_-14px_rgba(0,0,0,0.35)]">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: project.color }} aria-hidden="true" />
              <span className="fb-ledger-stamp px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/10">
                {project.key}
              </span>
              <h2 className="font-display text-3xl font-normal tracking-[-0.02em] text-slate-900 dark:text-slate-50">
                {project.name}
              </h2>
              <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full border ${HEALTH_META[project.health].badge}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[project.health].dot}`} aria-hidden="true" />
                {HEALTH_META[project.health].label}
              </span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{project.charter}</p>
          </div>

          {perms.canEditProject && (
            <div className="shrink-0">
              <label htmlFor={healthId} className="block text-xs font-medium text-slate-400 mb-1">
                Project Health
              </label>
              <select
                id={healthId}
                value={project.health}
                onChange={(e) => onUpdateHealth(e.target.value as HealthStatus)}
                className="h-10 text-xs font-medium px-3.5 rounded-xl border border-slate-200 dark:border-white/12 bg-white/80 dark:bg-white/[0.06]"
              >
                <option value="on-track">On Track</option>
                <option value="at-risk">At Risk</option>
                <option value="off-track">Off Track</option>
              </select>
            </div>
          )}
        </div>

        {/* Overall Completion Bar + Big Simplistic Actions */}
        <div className="pt-4 border-t border-slate-200/70 dark:border-white/8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 max-w-md space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">Overall Delivery Progress</span>
              <span className="font-mono font-medium tabular-nums text-indigo-600 dark:text-indigo-400">
                {metrics.pct}% ({metrics.doneTasks}/{project.tasks.length} tasks)
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-slate-200/80 dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-indigo-500 fb-progress-fill"
                style={{ width: `${metrics.pct}%` }}
              />
            </div>
          </div>

          {onQuickAction && (
            <div className="flex flex-wrap items-center gap-2.5">
              {perms.canEditTasks && (
                <button type="button" onClick={() => onQuickAction('task')} className="fb-btn-primary">
                  <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" /> Create Task
                </button>
              )}
              {perms.canManageRequirements && (
                <button type="button" onClick={() => onQuickAction('requirement')} className="fb-btn-glass">
                  <ClipboardList className="w-4 h-4 text-indigo-400" strokeWidth={1.6} aria-hidden="true" /> Add Requirement
                </button>
              )}
              {perms.canEditDocs && (
                <button type="button" onClick={() => onQuickAction('document')} className="fb-btn-glass">
                  <Upload className="w-4 h-4 text-indigo-400" strokeWidth={1.6} aria-hidden="true" /> Upload Document
                </button>
              )}
              {perms.canManageMeetings && (
                <button type="button" onClick={() => onQuickAction('meeting')} className="fb-btn-glass">
                  <Video className="w-4 h-4 text-indigo-400" strokeWidth={1.6} aria-hidden="true" /> Schedule Meeting
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 5-Question Control KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 fb-stagger">
        <button
          type="button"
          onClick={() => onNavigateTab?.('board')}
          className="text-left fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5"
        >
          <div className="text-xs text-slate-500 font-medium">Tasks Breakdown</div>
          <div className="text-2xl font-bold mt-1">{metrics.openTasks} open</div>
          <div className="text-xs text-slate-400 mt-1.5 flex items-center gap-2 flex-wrap">
            <span className="text-emerald-600 dark:text-emerald-400 font-medium">{metrics.doneTasks} done</span>
            {metrics.overdueTasks.length > 0 && (
              <span className="text-rose-600 dark:text-rose-400 font-semibold">• {metrics.overdueTasks.length} overdue</span>
            )}
            {metrics.blockedTasks.length > 0 && (
              <span className="text-amber-600 dark:text-amber-400 font-semibold">• {metrics.blockedTasks.length} blocked</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('sprints')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-2xl p-5 transition-colors"
        >
          <div className="text-xs text-slate-500 font-medium">Active Sprint</div>
          <div className="text-lg font-bold mt-1 truncate">
            {metrics.activeSprint ? metrics.activeSprint.name : 'No active sprint'}
          </div>
          <div className="text-xs text-slate-400 mt-1.5">
            {metrics.activeSprint
              ? `${metrics.activeSprintRemaining}/${metrics.activeSprintCommitted} pts left • ${
                  metrics.activeSprintDaysLeft !== null && metrics.activeSprintDaysLeft >= 0
                    ? `${metrics.activeSprintDaysLeft}d remaining`
                    : 'Ended'
                }`
              : 'Plan or activate a sprint'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.('requirements')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-2xl p-5 transition-colors"
        >
          <div className="text-xs text-slate-500 font-medium">Requirements</div>
          <div className="text-2xl font-bold mt-1">{metrics.reqTotal} specs</div>
          <div className="text-xs text-slate-400 mt-1.5">
            {metrics.reqApproved} approved • {metrics.reqPending} pending • {metrics.reqDone} done
          </div>
        </button>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">
            {perms.canViewBudget ? 'Budget & EVM CPI' : 'Deliverables'}
          </div>
          {perms.canViewBudget ? (
            <>
              <div className={`text-2xl font-bold mt-1 ${financials.burnRate >= 85 ? 'text-rose-500' : ''}`}>
                {financials.burnRate}%
              </div>
              <div className="text-xs text-slate-400 mt-1.5">
                {formatCurrency(financials.actualSpend, project.currency)} / {formatCurrency(project.totalBudget, project.currency)} • CPI {financials.cpi.toFixed(2)}
              </div>
            </>
          ) : (
            <>
              <div className="text-2xl font-bold mt-1">{project.deliverables?.length || 0}</div>
              <div className="text-xs text-slate-400 mt-1.5">
                {(project.deliverables || []).filter((d) => d.status === 'approved').length} approved • {metrics.openIssues} open issues
              </div>
            </>
          )}
        </div>
      </div>

      {/* Attention Required + Upcoming Schedule (Answers Questions 3, 4 & 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <AlertCircle className={`w-4 h-4 ${metrics.attentionCount > 0 ? 'text-rose-500' : 'text-emerald-500'}`} aria-hidden="true" />
              Attention Required ({metrics.attentionCount})
            </h3>
            <span className="text-xs text-slate-400">Overdue, blocked &amp; approvals</span>
          </div>

          {metrics.attentionCount === 0 ? (
            <div className="p-6 text-center rounded-xl bg-emerald-50/60 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              All clear — no overdue tasks, blockers, or pending approvals right now.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
              {metrics.overdueTasks.slice(0, 4).map((t) => (
                <button
                  key={`ov-${t.id}`}
                  type="button"
                  onClick={() => onOpenTask?.(t.id)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/20 hover:border-rose-400 text-left"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-rose-600 dark:text-rose-400 mr-1.5">{t.key}</span>
                    <span className="font-medium truncate">{t.title}</span>
                  </div>
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-300 shrink-0">
                    Overdue {formatDateShort(t.dueDate)}
                  </span>
                </button>
              ))}
              {metrics.blockedTasks.slice(0, 3).map((t) => (
                <button
                  key={`blk-${t.id}`}
                  type="button"
                  onClick={() => onOpenTask?.(t.id)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20 hover:border-amber-400 text-left"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-bold text-amber-700 dark:text-amber-400 mr-1.5">{t.key}</span>
                    <span className="font-medium truncate">{t.title}</span>
                  </div>
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 shrink-0">Blocked</span>
                </button>
              ))}
              {metrics.pendingReqs.map((r) => (
                <button
                  key={`pr-${r.id}`}
                  type="button"
                  onClick={() => onNavigateTab?.('requirements', r.id)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-left"
                >
                  <span className="truncate font-medium">Review requirement {r.key}: {r.title}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
              {metrics.pendingFiles.map((f) => (
                <button
                  key={`pf-${f.id}`}
                  type="button"
                  onClick={() => onNavigateTab?.('docs', '__files__')}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-left"
                >
                  <span className="truncate font-medium">Approve document: {f.filename} (v{f.version})</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
              {metrics.pendingExpenses.map((ex) => (
                <button
                  key={`pe-${ex.id}`}
                  type="button"
                  onClick={() => onNavigateTab?.('budget', ex.id)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-left"
                >
                  <span className="truncate font-medium">
                    Approve expense: {ex.title} ({formatCurrency(ex.amount, project.currency)})
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Coming Up Next
            </h3>
            <span className="text-xs text-slate-400">Meetings, milestones &amp; deliverables</span>
          </div>

          {metrics.upcomingMeetings.length === 0 &&
          metrics.upcomingMilestones.length === 0 &&
          metrics.upcomingDeliverables.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-400">
              No upcoming meetings, milestones, or deliverables scheduled.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1 text-xs">
              {metrics.upcomingMeetings.map((mt) => (
                <button
                  key={mt.id}
                  type="button"
                  onClick={() => onNavigateTab?.('meetings', mt.id)}
                  className="w-full flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 hover:border-emerald-400 text-left"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <Video className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-medium truncate">{mt.title}</span>
                  </div>
                  <span className="text-xs font-mono text-emerald-700 dark:text-emerald-300 shrink-0">
                    {formatDateShort(mt.date)} {mt.startTime}
                  </span>
                </button>
              ))}
              {metrics.upcomingMilestones.map((ms) => (
                <div
                  key={ms.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <Flag className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="font-medium truncate">{ms.title}</span>
                  </div>
                  <span className={`text-xs font-mono shrink-0 ${isOverdue(ms.dueDate) ? 'text-rose-500 font-semibold' : 'text-slate-500'}`}>
                    {formatDateShort(ms.dueDate, true)}
                  </span>
                </div>
              ))}
              {metrics.upcomingDeliverables.map((del) => (
                <div
                  key={del.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <PackageCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span className="font-medium truncate">{del.name}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-500 shrink-0">
                    {formatDateShort(del.dueDate, true)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sprint Velocity Chart & Column Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Sprint Cycles &amp; Velocity (Story Points)
            </h3>
            {perms.canManageSprints && (
              <button
                type="button"
                onClick={() => setShowSprintForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
              >
                <Plus className="w-3 h-3" /> New Sprint
              </button>
            )}
          </div>

          {showSprintForm && perms.canManageSprints && (
            <form onSubmit={handleAddSprint} className="mb-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  aria-label="Sprint name"
                  value={sprintName}
                  onChange={(e) => setSprintName(e.target.value)}
                  placeholder="Sprint 16"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  aria-label="Sprint goal"
                  value={sprintGoal}
                  onChange={(e) => setSprintGoal(e.target.value)}
                  placeholder="Sprint goal..."
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="date"
                  required
                  aria-label="Sprint start date"
                  value={sprintStart}
                  onChange={(e) => setSprintStart(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="date"
                  required
                  aria-label="Sprint end date"
                  value={sprintEnd}
                  onChange={(e) => setSprintEnd(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowSprintForm(false)} className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
                  Cancel
                </button>
                <button type="submit" className="px-3 py-1 text-xs font-semibold rounded-lg bg-indigo-600 text-white">
                  Create
                </button>
              </div>
            </form>
          )}

          {metrics.sprintVelocity.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">No sprints configured for this project yet.</div>
          ) : (
            <div className="space-y-3">
              {metrics.sprintVelocity.map(({ sprint, committed, completed }) => (
                <div key={sprint.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold truncate">{sprint.name}</span>
                        <span
                          className={`text-xs font-semibold px-1.5 py-0.5 rounded uppercase ${
                            sprint.status === 'active'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : sprint.status === 'completed'
                              ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                          }`}
                        >
                          {sprint.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">
                        {formatDateShort(sprint.startDate)} – {formatDateShort(sprint.endDate)} {sprint.goal && `• ${sprint.goal}`}
                      </div>
                    </div>
                    {perms.canManageSprints && sprint.status === 'planned' && (
                      <button
                        type="button"
                        onClick={() => onUpdateSprintStatus(sprint.id, 'active')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
                      >
                        <Play className="w-2.5 h-2.5" /> Start
                      </button>
                    )}
                    {perms.canManageSprints && sprint.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onUpdateSprintStatus(sprint.id, 'completed')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0"
                      >
                        <CheckCircle2 className="w-2.5 h-2.5" /> Complete
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Completed vs Committed</span>
                      <span className="font-mono font-semibold">{completed} / {committed} pts</span>
                    </div>
                    <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                      <div
                        className="h-full bg-indigo-300 dark:bg-indigo-500/40 absolute left-0 top-0"
                        style={{ width: `${Math.round((committed / maxVel) * 100)}%` }}
                      />
                      <div
                        className="h-full bg-emerald-500 absolute left-0 top-0"
                        style={{ width: `${Math.round((completed / maxVel) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Workflow Distribution & Epics */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold mb-3">Workflow Stage Distribution</h3>
            <div className="space-y-2.5">
              {metrics.colDistribution.map((col) => {
                const barPct = project.tasks.length ? Math.round((col.count / project.tasks.length) * 100) : 0;
                return (
                  <div key={col.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                        {col.name}
                      </span>
                      <span className="font-mono text-slate-500">{col.count} ({barPct}%)</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${barPct}%`, backgroundColor: col.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {project.epics.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold mb-2.5">Strategic Epics</h3>
              <div className="space-y-2">
                {project.epics.map((ep) => {
                  const epTasks = project.tasks.filter((t) => t.epicId === ep.id);
                  const epDone = epTasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
                  const epPct = epTasks.length ? Math.round((epDone / epTasks.length) * 100) : 0;
                  return (
                    <div key={ep.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: ep.color }} />
                          {ep.name}
                        </span>
                        <span className="text-xs font-mono text-slate-500">{epDone}/{epTasks.length} ({epPct}%)</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{ep.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Milestones */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <h3 className="text-sm font-bold flex items-center gap-2 mb-4">
          <Flag className="w-4 h-4 text-indigo-500" aria-hidden="true" />
          Delivery Milestones &amp; Key Gates
        </h3>
        <div className="space-y-2.5 mb-4">
          {metrics.sortedMilestones.map((m) => {
            const overdue = isOverdue(m.dueDate, m.completed);
            return (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
              >
                <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={m.completed}
                    disabled={!perms.canEditTasks}
                    onChange={() => onToggleMilestone(m.id, !m.completed)}
                    className="w-4 h-4 rounded accent-indigo-600"
                  />
                  <span className={`text-sm font-medium truncate ${m.completed ? 'line-through text-slate-400' : ''}`}>
                    {m.title}
                  </span>
                </label>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-medium flex items-center gap-1 ${
                      overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatDateShort(m.dueDate, true)}
                    {overdue && ' (Overdue)'}
                  </span>
                  {perms.canEditProject && (
                    <button
                      type="button"
                      onClick={() => onDeleteMilestone(m.id)}
                      aria-label={`Delete milestone ${m.title}`}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {perms.canEditTasks && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
            <button
              type="button"
              aria-expanded={showMilestoneForm}
              onClick={() => setShowMilestoneForm((v) => !v)}
              className="fb-btn-glass !h-9 !px-3.5 !text-xs"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
              {showMilestoneForm ? 'Hide milestone form' : 'Add milestone'}
            </button>
            <div className="fb-collapse" data-open={showMilestoneForm}>
              <div className="fb-collapse-inner">
                <form
                  onSubmit={(e) => {
                    handleAddMilestone(e);
                    setShowMilestoneForm(false);
                  }}
                  className="flex flex-wrap gap-2 pt-1"
                >
                  <label htmlFor={mTitleId} className="sr-only">New milestone title</label>
                  <input
                    id={mTitleId}
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Milestone title..."
                    className="flex-1 min-w-[200px] h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <label htmlFor={mDueId} className="sr-only">Milestone due date</label>
                  <input
                    id={mDueId}
                    type="date"
                    required
                    value={newDue}
                    onChange={(e) => setNewDue(e.target.value)}
                    className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <button type="submit" className="fb-btn-primary !h-10 !px-4 !text-xs">
                    Save milestone
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Deliverables & Sign-Offs + Project Activity Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Deliverables &amp; Approvals ({project.deliverables?.length || 0})
            </h3>
            {perms.canEditTasks && onCreateDeliverable && (
              <button
                type="button"
                aria-expanded={showDeliverableForm}
                onClick={() => setShowDeliverableForm((v) => !v)}
                className="fb-btn-glass !h-9 !px-3.5 !text-xs"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-400" aria-hidden="true" />
                {showDeliverableForm ? 'Close' : 'Add deliverable'}
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {(project.deliverables || []).length === 0 ? (
              <div className="text-xs text-slate-400 py-5 text-center">
                No deliverables tracked yet. Add formal handoff artifacts linked to requirements or vault files below.
              </div>
            ) : (
              (project.deliverables || []).map((del) => {
                const owner = userMap.get(del.ownerId);
                const req = del.requirementId ? reqMap.get(del.requirementId) : undefined;
                const file = del.fileId ? fileMap.get(del.fileId) : undefined;
                const overdue = isOverdue(del.dueDate, del.status === 'approved');
                return (
                  <div
                    key={del.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white">{del.name}</span>
                          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full uppercase ${DELIVERABLE_BADGE[del.status]}`}>
                            {del.status.replace('_', ' ')}
                          </span>
                          {req && (
                            <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                              {req.key}
                            </span>
                          )}
                          {file && (
                            <a
                              href={file.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 hover:underline"
                            >
                              {file.filename}
                            </a>
                          )}
                        </div>
                        {del.evidence && <div className="text-slate-500 mt-1">Evidence: {del.evidence}</div>}
                        <div className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                          <span>Owner: {owner?.name || 'Unassigned'}</span>
                          <span className={overdue ? 'text-rose-500 font-semibold' : ''}>
                            • Due {formatDateShort(del.dueDate, true)}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {perms.canEditTasks && onUpdateDeliverable && del.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void onUpdateDeliverable(del.id, { status: 'in_review' })}
                            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs font-semibold"
                          >
                            Submit Review
                          </button>
                        )}
                        {perms.canApproveRequirements && onUpdateDeliverable && del.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => void onUpdateDeliverable(del.id, { status: 'approved' })}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                          >
                            Approve
                          </button>
                        )}
                        {perms.canApproveRequirements && onUpdateDeliverable && del.status === 'in_review' && (
                          <button
                            type="button"
                            onClick={() => void onUpdateDeliverable(del.id, { status: 'rejected' })}
                            className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                          >
                            Reject
                          </button>
                        )}
                        {perms.canEditProject && onDeleteDeliverable && (
                          <button
                            type="button"
                            aria-label={`Delete deliverable ${del.name}`}
                            onClick={() => onDeleteDeliverable(del.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {perms.canEditTasks && onCreateDeliverable && (
            <div className="fb-collapse" data-open={showDeliverableForm}>
              <div className="fb-collapse-inner">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!delName.trim() || !delDue) return;
                    void onCreateDeliverable({
                      name: delName.trim(),
                      dueDate: delDue,
                      ownerId: delOwner || undefined,
                      requirementId: delReqId || undefined,
                      fileId: delFileId || undefined,
                      evidence: delEvidence.trim() || undefined,
                    }).then(() => {
                      setDelName('');
                      setDelEvidence('');
                      setDelReqId('');
                      setDelFileId('');
                      setShowDeliverableForm(false);
                    });
                  }}
                  className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs"
                >
              <input
                required
                aria-label="Deliverable name"
                value={delName}
                onChange={(e) => setDelName(e.target.value)}
                placeholder="Deliverable name (e.g. Signed Architecture Spec)..."
                className="sm:col-span-5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <select
                aria-label="Deliverable owner"
                value={delOwner}
                onChange={(e) => setDelOwner(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Owner (Me)</option>
                {users.filter((u) => u.role !== 'viewer').map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
              <input
                type="date"
                required
                aria-label="Deliverable due date"
                value={delDue}
                onChange={(e) => setDelDue(e.target.value)}
                className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <select
                aria-label="Linked requirement"
                value={delReqId}
                onChange={(e) => setDelReqId(e.target.value)}
                className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Link Requirement (optional)</option>
                {(project.requirements || []).map((r) => (
                  <option key={r.id} value={r.id}>{r.key} — {r.title}</option>
                ))}
              </select>
              <select
                aria-label="Linked vault file"
                value={delFileId}
                onChange={(e) => setDelFileId(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Vault File (optional)</option>
                {(project.files || []).map((f) => (
                  <option key={f.id} value={f.id}>{f.filename} (v{f.version})</option>
                ))}
              </select>
              <input
                aria-label="Completion evidence or link"
                value={delEvidence}
                onChange={(e) => setDelEvidence(e.target.value)}
                placeholder="Evidence / note..."
                className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <button
                type="submit"
                className="sm:col-span-2 fb-btn-primary !h-9 !px-3 !text-xs"
              >
                Add
              </button>
                </form>
              </div>
            </div>
          )}
        </div>

        {/* Project Activity Feed */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Project Activity Feed
            </h3>
            <select
              aria-label="Filter project activity"
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value)}
              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option value="all">All Events</option>
              <option value="task">Tasks</option>
              <option value="requirement">Requirements</option>
              <option value="doc">Docs &amp; Files</option>
              <option value="meeting">Meetings</option>
              <option value="issue">Issues</option>
              <option value="project">Project</option>
            </select>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {projectActivity.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No recorded activity for this project yet.</div>
            ) : (
              projectActivity.map((entry) => {
                const actor = userMap.get(entry.userId);
                return (
                  <div key={entry.id} className="flex items-start gap-2.5 text-xs pb-2.5 border-b border-slate-100 dark:border-slate-800/70 last:border-0">
                    <span
                      className={`w-6 h-6 rounded-full ${actor?.color || 'bg-slate-500'} text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      {actor?.initials || '?'}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-800 dark:text-slate-200 leading-snug">
                        <span className="font-semibold">{actor?.name || 'Team Member'}</span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">{entry.action}</span>{' '}
                        <span className="font-medium">{entry.target}</span>
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <span className="uppercase font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800">{entry.category}</span>
                        <span>{formatRelativeTime(entry.timestamp)}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Initiatives & OKRs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <Target className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Initiatives &amp; OKRs ({(project.objectives || []).length})
            </h3>
            <p className="text-slate-500 mt-0.5">Track quarterly objectives and measurable key results rolled up to the Portfolio.</p>
          </div>
          {perms.canManageSprints && onCreateObjective && (
            <button
              type="button"
              onClick={() => setShowOkrForm((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add OKR
            </button>
          )}
        </div>

        {showOkrForm && onCreateObjective && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!okrTitle.trim() || !okrKrTitle.trim()) return;
              const ok = await onCreateObjective({
                title: okrTitle.trim(),
                quarter: okrQuarter.trim() || 'Q4 2026',
                keyResults: [{ title: okrKrTitle.trim(), current: 0, target: Math.max(1, okrKrTarget), unit: okrKrUnit.trim() || '%' }],
              });
              if (ok !== false) {
                setOkrTitle('');
                setOkrKrTitle('');
                setShowOkrForm(false);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800"
          >
            <input
              required
              aria-label="Objective title"
              value={okrTitle}
              onChange={(e) => setOkrTitle(e.target.value)}
              placeholder="Objective (e.g. Achieve enterprise SOC-2 readiness)"
              className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <input
              aria-label="Quarter"
              value={okrQuarter}
              onChange={(e) => setOkrQuarter(e.target.value)}
              placeholder="Q4 2026"
              className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
            <input
              required
              aria-label="Primary key result"
              value={okrKrTitle}
              onChange={(e) => setOkrKrTitle(e.target.value)}
              placeholder="Key Result (e.g. 100% critical controls verified)"
              className="sm:col-span-3 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="sm:col-span-2 flex gap-1">
              <input
                type="number"
                min={1}
                aria-label="Target value"
                value={okrKrTarget}
                onChange={(e) => setOkrKrTarget(Math.max(1, Number(e.target.value) || 1))}
                className="w-2/3 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
              />
              <input
                aria-label="Unit"
                value={okrKrUnit}
                onChange={(e) => setOkrKrUnit(e.target.value)}
                className="w-1/3 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
            </div>
            <button type="submit" className="sm:col-span-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
              Save
            </button>
          </form>
        )}

        {(project.objectives || []).length === 0 ? (
          <p className="text-slate-400">No objectives configured for this project yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(project.objectives || []).map((obj) => {
              const pct = computeObjectiveProgress(obj);
              return (
                <div key={obj.id} className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{obj.quarter}</span>
                      <div className="font-bold text-slate-900 dark:text-white mt-0.5">{obj.title}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono font-bold text-sm">{pct}%</span>
                      {perms.canManageSprints && onDeleteObjective && (
                        <button
                          type="button"
                          aria-label={`Delete objective ${obj.title}`}
                          onClick={() => onDeleteObjective(obj.id)}
                          className="p-1 rounded text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="space-y-1.5 pt-1">
                    {obj.keyResults.map((kr) => (
                      <div key={kr.id} className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300 truncate">{kr.title}</span>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono">
                          <span>
                            {kr.current}/{kr.target}
                            {kr.unit}
                          </span>
                          {perms.canManageSprints && onUpdateObjective && kr.current < kr.target && (
                            <button
                              type="button"
                              onClick={() => {
                                const step = Math.max(1, Math.round(kr.target * 0.1));
                                const nextKrs = obj.keyResults.map((k) =>
                                  k.id === kr.id ? { ...k, current: Math.min(k.target, k.current + step) } : k
                                );
                                void onUpdateObjective(obj.id, { keyResults: nextKrs });
                              }}
                              className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-100"
                            >
                              +10%
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Client Portal Share Link & Stakeholder Intake Triage */}
      {(perms.canEditProject || (perms.canEditTasks && (project.intakeQueue || []).length > 0)) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {perms.canEditProject && onUpdatePortal && (
            <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                    <Globe className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                    Branded Client Portal
                  </h3>
                  <p className="text-slate-500 mt-0.5">
                    Zero-leak public share link showing milestones, deliverables, releases, and stakeholder intake (never budgets or code).
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(project.portal?.enabled)}
                  aria-label="Enable Client Portal"
                  onClick={() => void onUpdatePortal({ enabled: !project.portal?.enabled })}
                  className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                    project.portal?.enabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <div className={`w-4 h-4 rounded-full bg-white transition-transform ${project.portal?.enabled ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {project.portal?.enabled && project.portal.token && (() => {
                const portalUrl =
                  typeof window !== 'undefined'
                    ? `${window.location.origin}/?portal=${encodeURIComponent(project.portal.token)}`
                    : `/?portal=${encodeURIComponent(project.portal.token)}`;
                return (
                  <div className="space-y-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        readOnly
                        aria-label="Client Portal share URL"
                        value={portalUrl}
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs truncate"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard
                            ?.writeText(portalUrl)
                            .then(() => {
                              setPortalCopied(true);
                              setTimeout(() => setPortalCopied(false), 1800);
                            })
                            .catch(() => undefined);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold inline-flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        {portalCopied ? 'Copied' : 'Copy'}
                      </button>
                      <a
                        href={portalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open Client Portal in new tab"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        title="Rotate share token (invalidates previous link)"
                        aria-label="Rotate portal token"
                        onClick={() => void onUpdatePortal({ rotateToken: true })}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/10"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-3 pt-1">
                      {(
                        [
                          ['showMilestones', 'Milestones'],
                          ['showDeliverables', 'Deliverables'],
                          ['showReleases', 'Releases'],
                          ['showRoadmap', 'Roadmap'],
                          ['allowIntake', 'Intake Form'],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-300">
                          <input
                            type="checkbox"
                            checked={Boolean(project.portal?.[field])}
                            onChange={(e) => void onUpdatePortal({ [field]: e.target.checked })}
                            className="rounded accent-indigo-600"
                          />
                          {label}
                        </label>
                      ))}
                    </div>

                    <div key={`${project.id}-${project.revision ?? 0}`} className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <input
                        aria-label="Portal brand title"
                        defaultValue={project.portal.brandTitle || ''}
                        placeholder="Custom portal title"
                        maxLength={100}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val !== (project.portal?.brandTitle || '')) {
                            void onUpdatePortal({ brandTitle: val });
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-slate-500 shrink-0">
                          <span>Accent</span>
                          <input
                            type="color"
                            aria-label="Portal accent color"
                            defaultValue={project.portal.accentColor || '#4f46e5'}
                            onBlur={(e) => {
                              if (e.target.value !== (project.portal?.accentColor || '#4f46e5')) {
                                void onUpdatePortal({ accentColor: e.target.value });
                              }
                            }}
                            className="w-7 h-7 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                          />
                        </label>
                        <input
                          type="date"
                          aria-label="Portal expiry date"
                          defaultValue={project.portal.expiresAt ? project.portal.expiresAt.slice(0, 10) : ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            void onUpdatePortal({ expiresAt: val ? `${val}T23:59:59.000Z` : null });
                          }}
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        />
                      </div>
                      <input
                        aria-label="Portal welcome message"
                        defaultValue={project.portal.welcomeMessage || ''}
                        placeholder="Short welcome message for stakeholders..."
                        maxLength={600}
                        onBlur={(e) => {
                          const val = e.target.value.trim();
                          if (val !== (project.portal?.welcomeMessage || '')) {
                            void onUpdatePortal({ welcomeMessage: val });
                          }
                        }}
                        className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {perms.canEditTasks && onTriageIntake && (
            <div
              className={`${
                perms.canEditProject ? 'lg:col-span-6' : 'lg:col-span-12'
              } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3 text-xs`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                  <Inbox className="w-4 h-4 text-amber-500" aria-hidden="true" />
                  Client Intake Triage ({(project.intakeQueue || []).filter((i) => i.status === 'pending').length} pending)
                </h3>
              </div>
              {(project.intakeQueue || []).length === 0 ? (
                <p className="text-slate-400 py-4">
                  No external intake requests yet. Enable the Client Portal &amp; Intake Form to collect structured client requests here.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                  {(project.intakeQueue || []).map((item) => (
                    <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{item.key}</span>
                          <span className="font-semibold text-slate-900 dark:text-white">{item.title}</span>
                          <span className="uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-semibold">
                            {item.category}
                          </span>
                          <span
                            className={`uppercase px-1.5 py-0.5 rounded font-semibold ${
                              item.status === 'accepted'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : item.status === 'declined'
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-slate-500 line-clamp-2">{item.description}</p>
                        <div className="text-slate-400">
                          From {item.requesterName} ({item.requesterEmail}) • {formatRelativeTime(item.createdAt)}
                        </div>
                      </div>
                      {item.status === 'pending' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void onTriageIntake(item.id, 'accept')}
                            className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                          >
                            Accept → Task
                          </button>
                          <button
                            type="button"
                            onClick={() => void onTriageIntake(item.id, 'decline')}
                            className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 font-semibold"
                          >
                            Decline
                          </button>
                        </div>
                      ) : item.convertedTaskId && onOpenTask ? (
                        <button
                          type="button"
                          onClick={() => onOpenTask(item.convertedTaskId!)}
                          className="text-indigo-600 dark:text-indigo-400 font-semibold hover:underline shrink-0"
                        >
                          Open task
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
