import { useMemo } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Sparkles,
  Video,
} from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { Permissions, Project, ProjectTabId, User, WorkspaceNotification } from '../../types';
import { diffCalendarDays, formatCurrency, formatDateShort, formatRelativeTime, isOverdue, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { isTaskActivelyBlocked } from '../../utils/scheduling';

interface TodayHomeViewProps {
  projects: Project[];
  currentUser: User;
  perms: Permissions;
  notifications: WorkspaceNotification[];
  onOpenTask: (projectId: string, taskId: string) => void;
  onNavigateProjectTab: (projectId: string, tab: ProjectTabId, entityId?: string) => void;
  onOpenCalendar: () => void;
  onRunReminders: () => Promise<void>;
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
}: TodayHomeViewProps) {
  const today = useMemo(() => relDate(0), []);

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

    const unread = notifications.filter((n) => !n.read).slice(0, 6);

    return { overdueOrBlocked, dueThisWeek, upcomingMeetings, pendingExpenses, pendingReqs, activeSprints, unread };
  }, [projects, currentUser.id, perms, notifications, today]);

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-6">
      {/* Greeting Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Good day, {currentUser.name.split(' ')[0]}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {summary.overdueOrBlocked.length} overdue/blocked • {summary.dueThisWeek.length} due this week •{' '}
            {summary.upcomingMeetings.length} upcoming meeting(s) • {summary.unread.length} unread alert(s)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onRunReminders()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Check Due Reminders
          </button>
          <button
            type="button"
            onClick={onOpenCalendar}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
          >
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            Open Workspace Calendar
          </button>
        </div>
      </div>

      {/* Active Sprints Strip */}
      {summary.activeSprints.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {summary.activeSprints.map(({ sprint, project, donePts, totalPts, daysLeft }) => {
            const pct = totalPts > 0 ? Math.round((donePts / totalPts) * 100) : 0;
            return (
              <button
                key={sprint.id}
                type="button"
                onClick={() => onNavigateProjectTab(project.id, 'board')}
                className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 rounded-2xl p-4 transition-all"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold flex items-center gap-1.5 truncate">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: project.color }} />
                    {project.name} — {sprint.name}
                  </span>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${daysLeft <= 2 ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                    {daysLeft >= 0 ? `${daysLeft}d left` : 'Past end'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate mb-2.5">{sprint.goal || 'Active delivery cycle'}</div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="text-slate-400">Sprint Progress</span>
                  <span className="font-mono font-semibold">{donePts}/{totalPts} pts ({pct}%)</span>
                </div>
                <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: project.color }} />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Main 2-Column Daily Loop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Tasks (Overdue/Blocked + Due This Week) */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              Needs Immediate Attention — Overdue &amp; Blocked ({summary.overdueOrBlocked.length})
            </h3>
            {summary.overdueOrBlocked.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                Zero overdue or blocked tasks assigned to you.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.overdueOrBlocked.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left p-3 rounded-xl bg-rose-50/40 dark:bg-rose-500/5 border border-rose-200/70 dark:border-rose-500/20 hover:border-rose-400 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-500">{t.key}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                        {t.blocked && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-600 text-white">
                            Blocked
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-semibold mt-1 truncate">{t.title}</div>
                      <div className="text-[11px] text-slate-400">{t.project.name}</div>
                    </div>
                    <span className="text-xs font-semibold text-rose-600 shrink-0">{formatDateShort(t.dueDate)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Due This Week ({summary.dueThisWeek.length})
            </h3>
            {summary.dueThisWeek.length === 0 ? (
              <div className="text-xs text-slate-400 py-4">No additional tasks due in the next 7 days.</div>
            ) : (
              <div className="space-y-2">
                {summary.dueThisWeek.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 hover:border-indigo-400 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-400">{t.key}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                      </div>
                      <div className="text-xs font-semibold mt-1 truncate">{t.title}</div>
                      <div className="text-[11px] text-slate-400">{t.project.name}</div>
                    </div>
                    <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 shrink-0">
                      {t.daysLeft === 0 ? 'Today' : t.daysLeft === 1 ? 'Tomorrow' : formatDateShort(t.dueDate)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Meetings, Approvals & Unread Mentions */}
        <div className="lg:col-span-5 space-y-5">
          {/* Upcoming Meetings */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
              <Video className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Upcoming Meetings ({summary.upcomingMeetings.length})
            </h3>
            {summary.upcomingMeetings.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">No upcoming meetings scheduled.</div>
            ) : (
              <div className="space-y-2">
                {summary.upcomingMeetings.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onNavigateProjectTab(m.project.id, 'meetings', m.id)}
                      className="text-left min-w-0 flex-1 hover:text-indigo-600"
                    >
                      <div className="font-semibold truncate">{m.title}</div>
                      <div className="text-[11px] text-slate-400">
                        {m.date === today ? 'Today' : formatDateShort(m.date)} • {m.startTime} {m.timezone} • {m.project.name}
                      </div>
                    </button>
                    {m.meetingUrl && (
                      <a
                        href={m.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold shrink-0"
                      >
                        Join <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending Approvals */}
          {(summary.pendingExpenses.length > 0 || summary.pendingReqs.length > 0) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-2.5">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-amber-500" aria-hidden="true" />
                Pending Your Review ({summary.pendingExpenses.length + summary.pendingReqs.length})
              </h3>
              {summary.pendingExpenses.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onNavigateProjectTab(e.project.id, 'budget', e.id)}
                  className="w-full text-left p-2.5 rounded-xl bg-amber-50/50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between text-xs hover:border-amber-400"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">Expense: {e.title}</div>
                    <div className="text-[11px] text-slate-500">{e.project.name}</div>
                  </div>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">
                    {formatCurrency(e.amount, e.currency || e.project.currency, true)}
                  </span>
                </button>
              ))}
              {summary.pendingReqs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onNavigateProjectTab(r.project.id, 'requirements', r.id)}
                  className="w-full text-left p-2.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-between text-xs hover:border-indigo-400"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{r.key}: {r.title}</div>
                    <div className="text-[11px] text-slate-500">{r.project.name} • Awaiting sign-off</div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-indigo-600 text-white shrink-0">
                    Review
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Unread Notifications */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h3 className="text-sm font-bold flex items-center gap-2 mb-3">
              <Bell className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Unread Alerts &amp; Mentions ({summary.unread.length})
            </h3>
            {summary.unread.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">All caught up!</div>
            ) : (
              <div className="space-y-2">
                {summary.unread.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (n.projectId && n.taskId) onOpenTask(n.projectId, n.taskId);
                      else if (n.projectId) onNavigateProjectTab(n.projectId, n.targetTab || 'overview', n.targetEntityId);
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 hover:border-indigo-400 text-xs"
                  >
                    <div className="font-semibold">{n.title}</div>
                    <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{n.body}</div>
                    <div className="text-[10px] text-slate-400 mt-1">{formatRelativeTime(n.createdAt)}</div>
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
