import { useMemo } from 'react';
import { Check, Clock, Users, X } from 'lucide-react';
import type { Permissions, Project, TimeLogStatus, User } from '../../types';
import { formatDateShort, getWeekBounds } from '../../utils/dates';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectResourcesTabProps {
  project: Project;
  allProjects: Project[];
  users: User[];
  perms: Permissions;
  onUpdateTimeLogStatus: (taskId: string, logId: string, status: TimeLogStatus) => void;
}

export function ProjectResourcesTab({
  project,
  allProjects,
  users,
  perms,
  onUpdateTimeLogStatus,
}: ProjectResourcesTabProps) {
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const weeks = useMemo(() => [-2, -1, 0, 1].map((offset) => getWeekBounds(offset)), []);

  const projectLogs = useMemo(
    () =>
      project.tasks
        .flatMap((t) =>
          (t.timeLogs || []).map((l) => ({ ...l, taskId: t.id, taskKey: t.key, taskTitle: t.title }))
        )
        .sort((a, b) => b.date.localeCompare(a.date)),
    [project.tasks]
  );

  // Compute cross-project weekly hours per user for the 4-week rolling heatmap
  const teamHeatmap = useMemo(() => {
    const members = users.filter(
      (u) => u.role !== 'viewer' && (u.role === 'admin' || (u.projectIds || []).includes(project.id))
    );
    const allLogs = allProjects.flatMap((p) => p.tasks.flatMap((t) => t.timeLogs || []));

    return members.map((u) => {
      const weekCells = weeks.map((w) => {
        const hrs = allLogs
          .filter((l) => l.userId === u.id && l.date >= w.start && l.date <= w.end)
          .reduce((s, l) => s + l.hours, 0);
        const ptoInWeek = (u.ptoDates || []).filter((d) => d >= w.start && d <= w.end).length;
        const effectiveCap = Math.max(8, (u.weeklyCapacity || 40) - ptoInWeek * 8);
        const pct = Math.round((hrs / effectiveCap) * 100);
        return { label: w.label, hrs: Math.round(hrs * 10) / 10, effectiveCap, pct, ptoInWeek };
      });
      const currentWeek = weekCells[2];
      return { user: u, weekCells, currentWeek };
    });
  }, [users, project.id, allProjects, weeks]);

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Capacity & timesheets`}
        title="People & workload"
        subtitle="4-week PTO-adjusted utilization heatmap and project timesheet approvals"
      />
      {/* 4-Week Cross-Project Capacity Heatmap */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Cross-Project Resource Capacity Heatmap (PTO-Adjusted)
          </h3>
          <span className="text-[11px] text-slate-400">
            Weekly logged hours across all assigned projects vs. weekly capacity
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 pr-4">Team Member</th>
                {weeks.map((w, idx) => (
                  <th key={w.start} className="py-2.5 px-3 text-center">
                    {idx === 2 ? `This Week (${w.label})` : w.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {teamHeatmap.map(({ user, weekCells }) => (
                <tr key={user.id}>
                  <td className="py-3 pr-4">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-7 h-7 rounded-full ${user.color} text-white text-[10px] font-bold flex items-center justify-center shrink-0`}>
                        {user.initials}
                      </span>
                      <div>
                        <div className="font-semibold">{user.name}</div>
                        <div className="text-[11px] text-slate-400">
                          {user.title}
                          {/* CRITICAL FIX: Only display hourlyRate when authorized AND non-null */}
                          {perms.canViewBudget && user.hourlyRate !== null && ` • $${user.hourlyRate}/hr`}
                        </div>
                      </div>
                    </div>
                  </td>
                  {weekCells.map((cell) => {
                    const tone =
                      cell.pct > 100
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
                        : cell.pct >= 75
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                        : cell.pct > 0
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30'
                        : 'bg-slate-50 text-slate-400 dark:bg-slate-800/50 border-slate-200/70 dark:border-slate-800';
                    return (
                      <td key={cell.label} className="py-3 px-2 text-center">
                        <div
                          role="progressbar"
                          aria-valuenow={cell.pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${user.name} utilization for ${cell.label}`}
                          className={`px-2.5 py-2 rounded-xl border ${tone}`}
                        >
                          <div className="font-mono font-bold">
                            {cell.hrs}h / {cell.effectiveCap}h
                          </div>
                          <div className="text-[10px]">
                            {cell.pct}%{cell.ptoInWeek > 0 ? ` • ${cell.ptoInWeek}d PTO` : ''}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Project Timesheet Log & Manager Approval Queue */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Project Timesheet Ledger &amp; Approvals ({projectLogs.length})
          </h3>
        </div>
        <div className="space-y-2 max-h-96 overflow-y-auto">
          {projectLogs.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">No time logged on this project yet.</div>
          ) : (
            projectLogs.map((l) => {
              const member = userMap.get(l.userId);
              return (
                <div
                  key={l.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold flex items-center gap-2 flex-wrap">
                      <span>{member?.name || 'Deleted User'}</span>
                      <span className="font-mono text-indigo-600 dark:text-indigo-400">{l.taskKey}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                        {l.billable !== false ? 'Billable' : 'Non-billable'}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${
                          l.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : l.status === 'rejected'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                        }`}
                      >
                        {l.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {l.note} • {formatDateShort(l.date, true)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{l.hours}h</span>
                    {perms.canApproveTimesheets && l.status === 'submitted' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onUpdateTimeLogStatus(l.taskId, l.id, 'approved')}
                          aria-label={`Approve ${l.hours}h timesheet entry for ${l.taskKey}`}
                          className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateTimeLogStatus(l.taskId, l.id, 'rejected')}
                          aria-label={`Reject ${l.hours}h timesheet entry for ${l.taskKey}`}
                          className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
