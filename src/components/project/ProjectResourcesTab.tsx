import type { Project, User } from '../../types';
import { formatDateShort } from '../../utils/dates';

interface ProjectResourcesTabProps {
  project: Project;
  users: User[];
}

export function ProjectResourcesTab({ project, users }: ProjectResourcesTabProps) {
  const logs = project.tasks.flatMap((t) =>
    (t.timeLogs || []).map((tl) => ({ ...tl, taskKey: t.key, taskTitle: t.title }))
  );

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
        <h3 className="text-sm font-bold mb-4">Project Team & Capacity Allocation</h3>
        <div className="space-y-4">
          {users
            .filter((u) => u.role !== 'viewer')
            .map((u) => {
              const hrs = logs.filter((l) => l.userId === u.id).reduce((s, l) => s + l.hours, 0);
              const pct = u.weeklyCapacity > 0 ? Math.round((hrs / u.weeklyCapacity) * 100) : 0;
              return (
                <div key={u.id} className="flex items-center gap-4">
                  <span
                    className={`w-9 h-9 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}
                  >
                    {u.initials}
                  </span>
                  <div className="flex-1">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="font-semibold">
                        {u.name} <span className="text-slate-400 font-normal">• ${u.hourlyRate}/hr</span>
                      </span>
                      <span className={`font-bold ${pct > 100 ? 'text-rose-600' : ''}`}>
                        {hrs.toFixed(1)}h / {u.weeklyCapacity}h ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pct > 100 ? 'bg-rose-500' : 'bg-indigo-500'}`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 font-bold text-sm">
          Timesheet Log
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {logs.length === 0 ? (
            <p className="p-6 text-center text-slate-400">No time logged yet.</p>
          ) : (
            logs.map((l) => {
              const u = users.find((x) => x.id === l.userId) || users[0];
              return (
                <div key={l.id} className="px-6 py-3 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-2">{l.taskKey}</span>
                    <span className="font-semibold">{l.taskTitle}</span>
                    <p className="text-slate-400 mt-0.5">
                      {u.name} • {l.note}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold">{l.hours}h</p>
                    <p className="text-slate-400">{formatDateShort(l.date)}</p>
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
