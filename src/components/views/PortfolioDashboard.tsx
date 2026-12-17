import { useMemo, useState } from 'react';
import { Activity, Download, Lock, Search, Target, TrendingUp } from 'lucide-react';
import { HEALTH_META } from '../../constants/rbac';
import type { AuditEntry, Permissions, Project, User } from '../../types';
import { formatCurrency, formatRelativeTime, getWeekBounds, isOverdue } from '../../utils/dates';
import { computeObjectiveProgress } from '../../utils/delivery';
import { exportAsCSV, exportAsJSON } from '../../utils/export';
import { getProjectFinancials, isDoneColumnId } from '../../utils/financials';
import { EmptyState, PageHeader } from '../common/UIPrimitives';

interface PortfolioDashboardProps {
  projects: Project[];
  users: User[];
  auditLog: AuditEntry[];
  perms: Permissions;
  onSelectProject: (id: string) => void;
  onToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export function PortfolioDashboard({
  projects,
  users,
  auditLog,
  perms,
  onSelectProject,
  onToast,
}: PortfolioDashboardProps) {
  const [auditFilter, setAuditFilter] = useState('');
  const [showAllAudit, setShowAllAudit] = useState(false);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const week = useMemo(() => getWeekBounds(0), []);

  const stats = useMemo(() => {
    const allTasks = projects.flatMap((p) =>
      p.tasks.map((t) => ({ ...t, isDone: isDoneColumnId(p, t.columnId) }))
    );
    const doneTasks = allTasks.filter((t) => t.isDone).length;
    const overdueTasks = allTasks.filter((t) => isOverdue(t.dueDate, t.isDone)).length;
    const financialsByProject = new Map(projects.map((p) => [p.id, getProjectFinancials(p, users)]));
    const totalBudget = projects.reduce((s, p) => s + p.totalBudget, 0);
    const totalSpend = projects.reduce((s, p) => s + (financialsByProject.get(p.id)?.actualSpend ?? 0), 0);
    return { allTasks, doneTasks, overdueTasks, financialsByProject, totalBudget, totalSpend };
  }, [projects, users]);

  const weeklyUtilization = useMemo(() => {
    const team = users.filter((u) => u.role !== 'viewer');
    const hoursByUser = new Map<string, number>();
    const openCountByUser = new Map<string, number>();

    for (const p of projects) {
      for (const t of p.tasks) {
        if (!isDoneColumnId(p, t.columnId)) {
          openCountByUser.set(t.assigneeId, (openCountByUser.get(t.assigneeId) || 0) + 1);
        }
        for (const l of t.timeLogs || []) {
          if (l.date >= week.start && l.date <= week.end) {
            hoursByUser.set(l.userId, (hoursByUser.get(l.userId) || 0) + l.hours);
          }
        }
      }
    }

    return team.map((u) => {
      const logged = Math.round((hoursByUser.get(u.id) || 0) * 10) / 10;
      const cap = Math.max(1, u.weeklyCapacity || 40);
      const pct = Math.min(150, Math.round((logged / cap) * 100));
      return { user: u, logged, cap, pct, openTasks: openCountByUser.get(u.id) || 0 };
    });
  }, [projects, users, week]);

  const filteredAudit = useMemo(() => {
    const q = auditFilter.trim().toLowerCase();
    if (!q) return auditLog;
    return auditLog.filter((a) => {
      const actor = userMap.get(a.userId)?.name || 'Unknown User';
      return (
        actor.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.target.toLowerCase().includes(q) ||
        a.project.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [auditLog, auditFilter, userMap]);

  const visibleAudit = showAllAudit ? filteredAudit : filteredAudit.slice(0, 10);
  const allObjectives = useMemo(
    () =>
      projects.flatMap((p) =>
        (p.objectives || []).map((obj) => ({
          projectId: p.id,
          projectKey: p.key,
          projectName: p.name,
          obj,
          pct: computeObjectiveProgress(obj),
        }))
      ),
    [projects]
  );

  const handleExportAudit = (fmt: 'csv' | 'json') => {
    const rows = filteredAudit.map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      actor: userMap.get(a.userId)?.name || 'Deleted User',
      category: a.category,
      action: a.action,
      target: a.target,
      project: a.project,
    }));
    if (rows.length === 0) {
      onToast('No audit entries to export', 'info');
      return;
    }
    const ok =
      fmt === 'csv'
        ? exportAsCSV(rows, 'flowboard-audit-log.csv')
        : exportAsJSON(rows, 'flowboard-audit-log.json');
    onToast(ok ? `Exported ${rows.length} audit entries (${fmt.toUpperCase()})` : 'Export failed', ok ? 'success' : 'error');
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6 fb-enter">
      <PageHeader
        kicker="Executive overview"
        title="Portfolio delivery"
        subtitle="Cross-project progress, earned-value budget health, team capacity, and audit trail"
      />

      {/* KPI Row — frosted glass cards with cursor spotlight */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 fb-stagger">
        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Active projects</div>
          <div className="text-[30px] leading-none font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-2.5">
            {projects.length}
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">
            {projects.filter((p) => p.health === 'on-track').length} on track •{' '}
            {projects.filter((p) => p.health !== 'on-track').length} attention
          </div>
        </div>

        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Portfolio completion</div>
          <div className="text-[30px] leading-none font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-2.5">
            {stats.allTasks.length ? Math.round((stats.doneTasks / stats.allTasks.length) * 100) : 0}%
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">
            {stats.doneTasks} of {stats.allTasks.length} tasks done
          </div>
        </div>

        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Budget spend</span>
            {!perms.canViewBudget && <Lock className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.5} aria-hidden="true" />}
          </div>
          {perms.canViewBudget ? (
            <>
              <div className="text-[30px] leading-none font-medium tabular-nums text-slate-900 dark:text-slate-100 mt-2.5">
                {formatCurrency(stats.totalSpend)}
              </div>
              <div className="text-xs text-slate-400 mt-2 tabular-nums">
                of {formatCurrency(stats.totalBudget)} ({stats.totalBudget ? Math.round((stats.totalSpend / stats.totalBudget) * 100) : 0}%)
              </div>
            </>
          ) : (
            <>
              <div className="text-xl font-medium mt-2.5 text-slate-400">Restricted</div>
              <div className="text-xs text-slate-400 mt-2">Financials masked for Client Viewer</div>
            </>
          )}
        </div>

        <div className="fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Overdue &amp; open risks</div>
          <div className="text-[30px] leading-none font-medium tabular-nums mt-2.5 text-rose-500">
            {stats.overdueTasks + projects.reduce((s, p) => s + p.issues.filter((i) => i.status !== 'Resolved').length, 0)}
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">{stats.overdueTasks} overdue tasks</div>
        </div>
      </div>

      {/* Project Cards */}
      <div>
        <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 mb-3">Projects</h3>
        {projects.length === 0 ? (
          <EmptyState
            illustration="general"
            title="No projects assigned yet"
            description="Create a new project from the sidebar or ask your workspace administrator to grant project access."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 fb-stagger">
            {projects.map((p) => {
              const fin = stats.financialsByProject.get(p.id)!;
              const doneCount = p.tasks.filter((t) => isDoneColumnId(p, t.columnId)).length;
              const pct = p.tasks.length ? Math.round((doneCount / p.tasks.length) * 100) : 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectProject(p.id)}
                  className="text-left fb-glass fb-spotlight fb-card-interactive border border-slate-200/80 dark:border-white/10 rounded-2xl p-6 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: p.color }} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">{p.name}</div>
                        <div className="fb-ledger-stamp">{p.key}</div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      <span className={`w-1.5 h-1.5 rounded-full ${HEALTH_META[p.health].dot}`} aria-hidden="true" />
                      {HEALTH_META[p.health].label}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mb-4">{p.charter}</p>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Progress</span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">{pct}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${p.name} completion`}
                      className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                    >
                      <div className="h-full rounded-full bg-indigo-600 fb-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between font-mono text-xs tabular-nums text-slate-400">
                    <span>{p.tasks.length} tasks • {p.milestones.length} milestones</span>
                    {perms.canViewBudget ? (
                      <span className={fin.burnRate >= 85 ? 'text-amber-600 font-medium' : ''}>
                        Burn {fin.burnRate}% • CPI {fin.cpi.toFixed(2)}
                      </span>
                    ) : (
                      <span>Client view</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Resource Utilization & Audit Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              Team utilization <span className="font-mono text-xs text-slate-400 font-normal">({week.label})</span>
            </h3>
          </div>
          <div className="space-y-3.5">
            {weeklyUtilization.map(({ user, logged, cap, pct, openTasks }) => (
              <div key={user.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-6 h-6 rounded-full ${user.color} text-white text-xs font-medium flex items-center justify-center shrink-0`}>
                      {user.initials}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{user.name}</span>
                    <span className="text-slate-400 truncate hidden sm:inline">• {user.title}</span>
                  </div>
                  <span className={`font-mono text-xs tabular-nums shrink-0 ${pct > 100 ? 'text-rose-500' : 'text-slate-500 dark:text-slate-400'}`}>
                    {logged}h / {cap}h ({pct}%) • {openTasks} open
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${user.name} weekly utilization`}
                  className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full fb-progress-fill ${pct > 100 ? 'bg-rose-500' : pct > 80 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
              {perms.canViewAuditLog ? 'Audit log' : 'Project activity'}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleExportAudit('csv')}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="w-3 h-3 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                CSV
              </button>
              <button
                type="button"
                onClick={() => handleExportAudit('json')}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Download className="w-3 h-3 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
                JSON
              </button>
            </div>
          </div>

          <div className="relative mb-3">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} aria-hidden="true" />
            <input
              type="text"
              aria-label="Filter audit events"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter audit log"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {visibleAudit.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-6">No matching audit entries</div>
            ) : (
              visibleAudit.map((a) => {
                const actor = userMap.get(a.userId);
                return (
                  <div key={a.id} className="flex items-start gap-3 text-xs pb-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <span
                      className={`w-6 h-6 rounded-full ${actor?.color || 'bg-slate-500'} text-white text-xs font-medium flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      {actor?.initials || '??'}
                    </span>
                    <div className="flex-1 min-w-0">
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-medium text-slate-900 dark:text-slate-100">{actor?.name || 'System'}</span>{' '}
                        {a.action}{' '}
                        <span className="font-medium text-indigo-600 dark:text-indigo-400">{a.target}</span>
                      </p>
                      <div className="font-mono text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                        <span>{a.project}</span>
                        <span>•</span>
                        <span title={a.timestamp}>{formatRelativeTime(a.timestamp)}</span>
                        <span className="capitalize text-slate-500">{a.category}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {filteredAudit.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllAudit((s) => !s)}
              className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              {showAllAudit ? 'Show fewer' : `View all ${filteredAudit.length} events`}
            </button>
          )}
        </div>
      </div>

      {/* Portfolio Strategic Initiatives / OKRs Rollup */}
      {allObjectives.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
              <Target className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Strategic Initiatives &amp; OKRs ({allObjectives.length})
            </h3>
            <span className="text-xs font-mono text-slate-500">
              Avg progress:{' '}
              <strong>
                {Math.round(allObjectives.reduce((s, o) => s + o.pct, 0) / allObjectives.length)}%
              </strong>
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {allObjectives.map(({ projectId, projectKey, obj, pct }) => (
              <button
                key={obj.id}
                type="button"
                onClick={() => onSelectProject(projectId)}
                className="text-left p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 hover:border-indigo-400 transition-colors space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {projectKey} • {obj.quarter}
                  </span>
                  <span className="font-mono font-bold">{pct}%</span>
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">{obj.title}</div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
