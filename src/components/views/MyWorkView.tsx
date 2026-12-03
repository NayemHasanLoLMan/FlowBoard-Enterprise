import { PRIORITY_META } from '../../constants/rbac';
import type { Project, User } from '../../types';
import { formatDateShort } from '../../utils/dates';

interface MyWorkViewProps {
  projects: Project[];
  currentUser: User;
  onOpenTask: (projectId: string, taskId: string) => void;
}

export function MyWorkView({ projects, currentUser, onOpenTask }: MyWorkViewProps) {
  const myTasks = projects.flatMap((p) =>
    p.tasks.filter((t) => t.assigneeId === currentUser.id).map((t) => ({ ...t, project: p }))
  );
  const myLogs = projects.flatMap((p) =>
    p.tasks.flatMap((t) =>
      (t.timeLogs || [])
        .filter((tl) => tl.userId === currentUser.id)
        .map((tl) => ({ ...tl, taskKey: t.key, taskTitle: t.title, projectName: p.name }))
    )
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
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 font-bold text-sm">
          My Assigned Tasks
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {myTasks.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-400">No tasks currently assigned to you.</p>
          ) : (
            myTasks.map((t) => {
              const pMeta = PRIORITY_META[t.priority] || PRIORITY_META.medium;
              const col = t.project.columns.find((c) => c.id === t.columnId);
              return (
                <div
                  key={t.id}
                  onClick={() => onOpenTask(t.project.id, t.id)}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[11px] font-mono text-slate-400">{t.key}</span>
                      <span className="text-[11px] text-slate-400">• {t.project.name}</span>
                      {col && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {col.name}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold truncate">{t.title}</p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${pMeta.badge}`}>
                      {pMeta.label}
                    </span>
                    <span className="text-xs text-slate-400">{formatDateShort(t.dueDate)}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 font-bold text-sm">
          My Recent Time Entries
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {myLogs.length === 0 ? (
            <p className="p-8 text-center text-slate-400">No time logged yet.</p>
          ) : (
            myLogs.map((l) => (
              <div key={l.id} className="px-5 py-3 flex items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-2">{l.taskKey}</span>
                  <span className="font-semibold">{l.taskTitle}</span>
                  <p className="text-slate-400 mt-0.5">
                    {l.projectName} • {l.note}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold">{l.hours}h</p>
                  <p className="text-slate-400">{formatDateShort(l.date)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
