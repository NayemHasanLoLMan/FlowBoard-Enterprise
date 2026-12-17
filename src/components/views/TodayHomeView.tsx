import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Plus,
  RefreshCw,
  Video,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { Permissions, Project, ProjectTabId, User, WorkspaceNotification } from '../../types';
import { diffCalendarDays, formatCurrency, formatDateShort, formatRelativeTime, isOverdue, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { isTaskActivelyBlocked } from '../../utils/scheduling';
import { readSnoozedMap, SNOOZE_CHANGED_EVENT } from '../layout/Topbar';
import { PageHeader } from '../common/UIPrimitives';

interface TodayHomeViewProps {
  projects: Project[];
  currentUser: User;
  perms: Permissions;
  notifications: WorkspaceNotification[];
  onOpenTask: (projectId: string, taskId: string) => void;
  onNavigateProjectTab: (projectId: string, tab: ProjectTabId, entityId?: string) => void;
  onOpenCalendar: () => void;
  onRunReminders: () => Promise<void>;
  onMarkNotificationRead?: (notifId: string) => void;
  onCreateTask?: () => void;
  onOpenTeam?: () => void;
  canCreateTask?: boolean;
  canManageUsers?: boolean;
}

export function TodayHomeView({
  projects,
  currentUser,
  perms,
  notifications,
  onOpenTask,
  onNavigateProjectTab,
  onOpenCalendar,
  onRunReminders,
  onMarkNotificationRead,
  onCreateTask,
  onOpenTeam,
  canCreateTask,
  canManageUsers,
}: TodayHomeViewProps) {
  const today = useMemo(() => relDate(0), []);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const bump = () => setNowMs(Date.now());
    window.addEventListener(SNOOZE_CHANGED_EVENT, bump);
    window.addEventListener('storage', bump);
    return () => {
      window.removeEventListener(SNOOZE_CHANGED_EVENT, bump);
      window.removeEventListener('storage', bump);
    };
  }, []);
  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`flowboard_onboarding_dismissed_${currentUser.id}`) === '1';
    } catch {
      return false;
    }
  });
  const formattedToday = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }).format(new Date()),
    []
  );

  const summary = useMemo(() => {
    const myOpenTasks = projects.flatMap((p) =>
      p.tasks
        .filter((t) => t.assigneeId === currentUser.id && !isDoneColumnId(p, t.columnId))
        .map((t) => ({
          ...t,
          project: p,
          overdue: isOverdue(t.dueDate, false),
          blocked: isTaskActivelyBlocked(p, t),
          daysLeft: t.dueDate ? diffCalendarDays(today, t.dueDate) : 999,
        }))
    );

    const overdueOrBlocked = myOpenTasks
      .filter((t) => t.overdue || t.blocked)
      .sort((a, b) => a.daysLeft - b.daysLeft);

    const dueThisWeek = myOpenTasks
      .filter((t) => !t.overdue && t.daysLeft >= 0 && t.daysLeft <= 7)
      .sort((a, b) => a.daysLeft - b.daysLeft);

    const upcomingMeetings = projects
      .flatMap((p) =>
        p.meetings
          .filter((m) => m.status === 'Upcoming' && m.date >= today)
          .map((m) => ({ ...m, project: p }))
      )
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .slice(0, 6);

    const pendingExpenses = perms.canApproveBudget
      ? projects.flatMap((p) =>
          p.expenses.filter((e) => e.status === 'Pending').map((e) => ({ ...e, project: p }))
        )
      : [];

    const pendingReqs = perms.canApproveRequirements
      ? projects.flatMap((p) =>
          (p.requirements || []).filter((r) => r.status === 'in_review').map((r) => ({ ...r, project: p }))
        )
      : [];

    const activeSprints = projects.flatMap((p) =>
      p.sprints
        .filter((s) => s.status === 'active')
        .map((s) => {
          const sTasks = p.tasks.filter((t) => t.sprintId === s.id);
          const donePts = sTasks
            .filter((t) => isDoneColumnId(p, t.columnId))
            .reduce((acc, t) => acc + (t.storyPoints || 0), 0);
          const totalPts = sTasks.reduce((acc, t) => acc + (t.storyPoints || 0), 0);
          return { sprint: s, project: p, donePts, totalPts, daysLeft: diffCalendarDays(today, s.endDate) };
        })
    );

    const snoozed = readSnoozedMap(currentUser.id);
    const allUnread = notifications.filter((n) => !n.read && (snoozed[n.id] || 0) <= nowMs);
    const unread = allUnread.slice(0, 6);
    const totalWorkspaceOpenTasks = projects.reduce(
      (sum, p) => sum + p.tasks.filter((t) => !isDoneColumnId(p, t.columnId)).length,
      0
    );

    return {
      overdueOrBlocked,
      dueThisWeek,
      upcomingMeetings,
      pendingExpenses,
      pendingReqs,
      activeSprints,
      unread,
      unreadCount: allUnread.length,
      totalWorkspaceOpenTasks,
    };
  }, [projects, currentUser.id, perms, notifications, today, nowMs]);

  const primaryProject = projects[0];
  const onboardingItems = useMemo(() => {
    if (!primaryProject) return [];
    return [
      {
        id: 'task',
        label: 'Track your first delivery task',
        done: projects.some((p) => p.tasks.length > 0),
        onAction: () => (canCreateTask && onCreateTask ? onCreateTask() : onNavigateProjectTab(primaryProject.id, 'board')),
      },
      {
        id: 'req_okr',
        label: 'Add a traceable requirement or OKR',
        done: projects.some((p) => (p.requirements || []).length > 0 || (p.objectives || []).length > 0),
        onAction: () => onNavigateProjectTab(primaryProject.id, 'requirements'),
      },
      {
        id: '2fa',
        label: 'Protect your account with TOTP 2FA',
        done: Boolean(currentUser.totpEnabled),
        onAction: () => onOpenTeam?.(),
      },
      {
        id: 'portal_or_auto',
        label: 'Enable Client Portal or workflow guardrails',
        done: projects.some((p) => Boolean(p.portal?.enabled) || (p.automations || []).length > 0),
        onAction: () => onNavigateProjectTab(primaryProject.id, 'overview'),
      },
    ];
  }, [primaryProject, projects, currentUser.totpEnabled, canCreateTask, onCreateTask, onNavigateProjectTab, onOpenTeam]);
  const onboardingDoneCount = onboardingItems.filter((i) => i.done).length;
  const showOnboarding = !checklistDismissed && onboardingItems.length > 0 && onboardingDoneCount < onboardingItems.length;

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6 fb-enter">
      {/* Contextual Date Header */}
      <PageHeader
        kicker="Daily workspace"
        title={formattedToday}
        subtitle={`Focused priorities, active sprints, and upcoming meetings across ${projects.length} project(s)`}
        actions={
          <>
            {canManageUsers && (
              <button type="button" onClick={() => void onRunReminders()} className="fb-btn-glass">
                <RefreshCw className="w-4 h-4 text-slate-400" strokeWidth={1.6} aria-hidden="true" />
                Check reminders
              </button>
            )}
            <button type="button" onClick={onOpenCalendar} className="fb-btn-primary">
              <Calendar className="w-4 h-4" strokeWidth={1.6} aria-hidden="true" />
              Workspace calendar
            </button>
          </>
        }
      />

      {/* Interactive Workspace Setup Checklist */}
      {showOnboarding && (
        <section
          aria-label="Workspace onboarding checklist"
          className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-500/30 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                Setup checklist • {onboardingDoneCount}/{onboardingItems.length} complete
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                Get the most out of FlowBoard Enterprise
              </h3>
            </div>
            <button
              type="button"
              aria-label="Dismiss setup checklist"
              onClick={() => {
                setChecklistDismissed(true);
                try {
                  localStorage.setItem(`flowboard_onboarding_dismissed_${currentUser.id}`, '1');
                } catch {
                  // ignore
                }
              }}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            {onboardingItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onAction}
                className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                  item.done
                    ? 'bg-emerald-50/60 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className={`font-medium flex items-center gap-2 ${item.done ? 'line-through opacity-80' : ''}`}>
                  <CheckCircle2 className={`w-4 h-4 shrink-0 ${item.done ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600'}`} />
                  {item.label}
                </span>
                {!item.done && <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* First-Run Onboarding Guide (only shown when workspace has 0 open tasks) */}
      {summary.totalWorkspaceOpenTasks === 0 && primaryProject && (
        <section
          aria-label="Getting started"
          className="fb-glass fb-spotlight border border-slate-200/80 dark:border-white/10 rounded-2xl p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <p className="font-mono text-xs text-indigo-600 dark:text-indigo-400">Workspace ready</p>
              <h3 className="text-lg font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                Start your first delivery cycle in 3 steps
              </h3>
            </div>
            {canCreateTask && onCreateTask && (
              <button type="button" onClick={onCreateTask} className="fb-btn-primary">
                <Plus className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                Create first task
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 fb-stagger">
            <button
              type="button"
              onClick={() => (canCreateTask && onCreateTask ? onCreateTask() : onNavigateProjectTab(primaryProject.id, 'board'))}
              className="text-left p-5 rounded-2xl bg-white/70 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 fb-spotlight fb-card-interactive"
            >
              <span className="font-mono text-xs text-slate-400">01</span>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1.5 flex items-center justify-between">
                <span>Add a task</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Press C anywhere or open {primaryProject.name} to log your first work item.
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateProjectTab(primaryProject.id, 'sprints')}
              className="text-left p-5 rounded-2xl bg-white/70 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 fb-spotlight fb-card-interactive"
            >
              <span className="font-mono text-xs text-slate-400">02</span>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1.5 flex items-center justify-between">
                <span>Plan your sprint</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Set a sprint goal, assign points, and track burndown on the Backlog view.
              </p>
            </button>
            <button
              type="button"
              onClick={() =>
                canManageUsers && onOpenTeam
                  ? onOpenTeam()
                  : onNavigateProjectTab(primaryProject.id, 'docs')
              }
              className="text-left p-5 rounded-2xl bg-white/70 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 fb-spotlight fb-card-interactive"
            >
              <span className="font-mono text-xs text-slate-400">03</span>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1.5 flex items-center justify-between">
                <span>{canManageUsers && onOpenTeam ? 'Invite your team' : 'Upload project specs'}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {canManageUsers && onOpenTeam
                  ? 'Add members with Admin, PM, Developer, or Client Viewer permissions.'
                  : 'Store requirements, markdown docs, and PDFs in the project vault.'}
              </p>
            </button>
          </div>
        </section>
      )}

      {/* Compact Tabular KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 fb-stagger">
        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Overdue &amp; blocked</div>
          <div
            className={`text-[30px] leading-none font-medium tabular-nums mt-2.5 ${
              summary.overdueOrBlocked.length > 0 ? 'text-rose-500' : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {summary.overdueOrBlocked.length}
          </div>
          <div className="text-xs text-slate-400 mt-2">Assigned to you</div>
        </div>
        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Due this week</div>
          <div className="text-[30px] leading-none font-medium tabular-nums mt-2.5 text-slate-900 dark:text-slate-100">
            {summary.dueThisWeek.length}
          </div>
          <div className="text-xs text-slate-400 mt-2">Next 7 days</div>
        </div>
        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active sprints</div>
          <div className="text-[30px] leading-none font-medium tabular-nums mt-2.5 text-slate-900 dark:text-slate-100">
            {summary.activeSprints.length}
          </div>
          <div className="text-xs text-slate-400 mt-2">Across {projects.length} project(s)</div>
        </div>
        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Unread alerts</div>
          <div className="text-[30px] leading-none font-medium tabular-nums mt-2.5 text-slate-900 dark:text-slate-100">
            {summary.unreadCount}
          </div>
          <div className="text-xs text-slate-400 mt-2">{summary.upcomingMeetings.length} upcoming meetings</div>
        </div>
      </div>

      {/* Active Sprints Strip */}
      {summary.activeSprints.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 fb-stagger">
          {summary.activeSprints.map(({ sprint, project, donePts, totalPts, daysLeft }) => {
            const pct = totalPts > 0 ? Math.round((donePts / totalPts) * 100) : 0;
            return (
              <button
                key={sprint.id}
                type="button"
                onClick={() => onNavigateProjectTab(project.id, 'board')}
                className="text-left fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5"
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: project.color }} />
                    {project.name} — {sprint.name}
                  </span>
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      daysLeft <= 2 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                    }`}
                  >
                    {daysLeft >= 0 ? `${daysLeft}d left` : 'Past end'}
                  </span>
                </div>
                <div className="text-xs text-slate-500 truncate mb-4">{sprint.goal || 'Active delivery cycle'}</div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-400">Sprint progress</span>
                  <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {donePts}/{totalPts} pts ({pct}%)
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full rounded-full bg-indigo-600 fb-progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Main 2-Column Daily Loop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Tasks (Overdue/Blocked + Due This Week) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500" strokeWidth={1.5} aria-hidden="true" />
                Needs attention
              </h3>
              <span className="font-mono text-xs tabular-nums text-slate-400">{summary.overdueOrBlocked.length}</span>
            </div>
            {summary.overdueOrBlocked.length === 0 ? (
              <div className="text-xs text-slate-400 py-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" strokeWidth={1.5} />
                No overdue or blocked tasks assigned to you
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.overdueOrBlocked.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left py-3 first:pt-0 last:pb-0 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-lg flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="fb-ledger-stamp">{t.key}</span>
                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                        {t.blocked && (
                          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-rose-600 text-white">
                            Blocked
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1 truncate">{t.title}</div>
                      <div className="text-xs text-slate-400">{t.project.name}</div>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400 shrink-0">
                      {formatDateShort(t.dueDate)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                Due this week
              </h3>
              <span className="font-mono text-xs tabular-nums text-slate-400">{summary.dueThisWeek.length}</span>
            </div>
            {summary.dueThisWeek.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">No tasks due in the next 7 days</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {summary.dueThisWeek.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left py-3 first:pt-0 last:pb-0 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-lg flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="fb-ledger-stamp">{t.key}</span>
                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                      </div>
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1 truncate">{t.title}</div>
                      <div className="text-xs text-slate-400">{t.project.name}</div>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
                      {t.daysLeft === 0 ? 'Today' : t.daysLeft === 1 ? 'Tomorrow' : formatDateShort(t.dueDate)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Meetings, Approvals & Unread Alerts */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Video className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                Upcoming meetings
              </h3>
              <span className="font-mono text-xs tabular-nums text-slate-400">{summary.upcomingMeetings.length}</span>
            </div>
            {summary.upcomingMeetings.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">No upcoming meetings scheduled</div>
            ) : (
              <div className="space-y-2">
                {summary.upcomingMeetings.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigateProjectTab(m.project.id, 'meetings', m.id)}
                      className="text-left min-w-0 flex-1 hover:text-indigo-600 transition-colors"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{m.title}</div>
                      <div className="font-mono text-xs text-slate-400 mt-0.5 tabular-nums">
                        {m.date === today ? 'Today' : formatDateShort(m.date)} • {m.startTime} {m.timezone} • {m.project.name}
                      </div>
                    </button>
                    {m.meetingUrl && /^https?:\/\//i.test(m.meetingUrl) && (
                      <a
                        href={m.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium shrink-0 transition-colors"
                      >
                        Join <ExternalLink className="w-3 h-3" strokeWidth={1.5} />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {(summary.pendingExpenses.length > 0 || summary.pendingReqs.length > 0) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                  Pending review
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  {summary.pendingExpenses.length + summary.pendingReqs.length}
                </span>
              </div>
              {summary.pendingExpenses.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onNavigateProjectTab(e.project.id, 'budget', e.id)}
                  className="w-full text-left p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">Expense: {e.title}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{e.project.name}</div>
                  </div>
                  <span className="font-mono font-medium tabular-nums text-amber-700 dark:text-amber-300 shrink-0">
                    {formatCurrency(e.amount, e.currency || e.project.currency, true)}
                  </span>
                </button>
              ))}
              {summary.pendingReqs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigateProjectTab(r.project.id, 'requirements', r.id)}
                  className="w-full text-left p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      <span className="font-mono text-slate-400 mr-1.5">{r.key}</span>
                      {r.title}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">{r.project.name} • Awaiting sign-off</div>
                  </div>
                  <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 shrink-0">Review</span>
                </button>
              ))}
            </div>
          )}

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Bell className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                Unread alerts
              </h3>
              <span className="font-mono text-xs tabular-nums text-slate-400">{summary.unreadCount}</span>
            </div>
            {summary.unread.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">No unread alerts</div>
            ) : (
              <div className="space-y-2">
                {summary.unread.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.read) onMarkNotificationRead?.(n.id);
                      if (n.projectId && n.taskId) onOpenTask(n.projectId, n.taskId);
                      else if (n.projectId) onNavigateProjectTab(n.projectId, n.targetTab || 'overview', n.targetEntityId);
                    }}
                    className="w-full text-left p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs transition-colors"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">{n.title}</div>
                    <div className="text-xs text-slate-500 line-clamp-1 mt-0.5">{n.body}</div>
                    <div className="font-mono text-xs text-slate-400 mt-1">{formatRelativeTime(n.createdAt)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
