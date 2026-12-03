import { Download } from 'lucide-react';
import { HEALTH_META } from '../../constants/rbac';
import type { AuditEntry, Project, User } from '../../types';
import { formatCurrency, isOverdue } from '../../utils/dates';
import { exportAsCSV, exportAsJSON } from '../../utils/export';
import { getProjectFinancials } from '../../utils/financials';

interface PortfolioDashboardProps {
  projects: Project[];
  users: User[];
  auditLog: AuditEntry[];
  onSelectProject: (id: string) => void;
}

export function PortfolioDashboard({
  projects,
  users,
  auditLog,
  onSelectProject,
}: PortfolioDashboardProps) {
  const allTasks = projects.flatMap((p) => {
    const doneColId = p.columns.find((c) => c.name.toLowerCase() === 'done')?.id;
    return p.tasks.map((t) => ({ ...t, projectName: p.name, projectId: p.id, doneColId }));
  });
  const completedTasks = allTasks.filter((t) => t.columnId === t.doneColId).length;
  const globalPct = allTasks.length ? Math.round((completedTasks / allTasks.length) * 100) : 0;

  const totalBudget = projects.reduce((s, p) => s + p.totalBudget, 0);
  const totalSpend = projects.reduce((s, p) => s + getProjectFinancials(p, users).actualSpend, 0);
  const overdueTasks = allTasks.filter((t) => isOverdue(t.dueDate, t.columnId === t.doneColId));

  const handleExportAuditCSV = () => {
    exportAsCSV(
      'flowboard-audit-log.csv',
      auditLog.map((a) => ({
        id: a.id,
        actor: users.find((u) => u.id === a.userId)?.name || a.userId,
        action: a.action,
        target: a.target,
        project: a.project,
        time: a.time,
      }))
    );
  };

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Active Projects</p>
          <p className="text-3xl font-bold">{projects.length}</p>
          <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-1.5 font-medium">
            {projects.filter((p) => p.health === 'on-track').length} On Track
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Global Task Completion</p>
          <div className="flex items-baseline gap-2">
            <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-400">{globalPct}%</p>
            <span className="text-xs text-slate-400">
              {completedTasks}/{allTasks.length} tasks
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-3 overflow-hidden">
            <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${globalPct}%` }} />
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Portfolio Budget vs. Spend</p>
          <p className="text-2xl font-bold">
            {formatCurrency(totalSpend)}{' '}
            <span className="text-xs font-normal text-slate-400">/ {formatCurrency(totalBudget)}</span>
          </p>
          <p className="text-xs text-slate-400 mt-2">
            {totalBudget ? Math.round((totalSpend / totalBudget) * 100) : 0}% utilized across portfolio
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Overdue Alerts</p>
          <p className={`text-3xl font-bold ${overdueTasks.length > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'}`}>
            {overdueTasks.length}
          </p>
          <p className="text-xs text-slate-400 mt-1.5">
            {overdueTasks.length > 0 ? 'Needs immediate triage' : 'All milestones on schedule'}
          </p>
        </div>
      </div>

      <div>
        <h2 className="text-sm font-bold mb-3">Project Portfolio</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {projects.map((p) => {
            const fin = getProjectFinancials(p, users);
            const doneId = p.columns.find((c) => c.name.toLowerCase() === 'done')?.id;
            const pct = p.tasks.length ? Math.round((p.tasks.filter((t) => t.columnId === doneId).length / p.tasks.length) * 100) : 0;
            const hMeta = HEALTH_META[p.health] || HEALTH_META['on-track'];
            return (
              <div
                key={p.id}
                onClick={() => onSelectProject(p.id)}
                className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 shadow-xs hover:shadow-md transition-all cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                    <h3 className="font-bold text-sm">{p.name}</h3>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${hMeta.badge}`}>
                    {hMeta.label}
                  </span>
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
                    <span>
                      {p.tasks.length} tasks • {p.issues.length} issues
                    </span>
                    <span>Burn: {fin.burnRate}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <h3 className="text-sm font-bold mb-4">Cross-Project Resource Utilization</h3>
          <div className="space-y-3.5">
            {users
              .filter((u) => u.role !== 'viewer')
              .map((u) => {
                const assignedCount = allTasks.filter((t) => t.assigneeId === u.id && t.columnId !== t.doneColId).length;
                const utilPct = Math.min(125, assignedCount * 28);
                const over = utilPct > 100;
                return (
                  <div key={u.id} className="flex items-center gap-3">
                    <span
                      className={`w-8 h-8 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}
                    >
                      {u.initials}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-semibold truncate">
                          {u.name} <span className="font-normal text-slate-400">({u.title})</span>
                        </span>
                        <span className={`font-semibold ${over ? 'text-rose-600' : 'text-slate-600 dark:text-slate-300'}`}>
                          {utilPct}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${over ? 'bg-rose-500' : utilPct > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, utilPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold">Global Audit & Activity Log</h3>
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleExportAuditCSV}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                onClick={() => exportAsJSON('flowboard-audit-log.json', auditLog)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="w-3 h-3" /> JSON
              </button>
            </div>
          </div>
          <div className="space-y-3">
            {auditLog.slice(0, 8).map((a) => {
              const actor = users.find((u) => u.id === a.userId) || users[0];
              return (
                <div key={a.id} className="flex items-start gap-3 text-xs">
                  <span
                    className={`w-6 h-6 rounded-full ${actor.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5`}
                  >
                    {actor.initials}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-slate-700 dark:text-slate-200">
                      <span className="font-semibold">{actor.name}</span> {a.action}{' '}
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">{a.target}</span>
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {a.project} • {a.time}
                    </p>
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
