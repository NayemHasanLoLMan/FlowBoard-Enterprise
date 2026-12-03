import { useMemo, useState } from 'react';
import { CheckSquare, Clock } from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { Project, User } from '../../types';
import { formatDateShort, getWeekBounds, isOverdue } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';

interface MyWorkViewProps {
  projects: Project[];
  currentUser: User;
  onOpenTask: (projectId: string, taskId: string) => void;
}

export function MyWorkView({ projects, currentUser, onOpenTask }: MyWorkViewProps) {
  const [range, setRange] = useState<'this-week' | 'last-week' | 'all'>('this-week');
  const [showCompleted, setShowCompleted] = useState(false);

  const thisWeek = useMemo(() => getWeekBounds(0), []);
  const lastWeek = useMemo(() => getWeekBounds(-1), []);

  const myTasks = useMemo(
    () =>
      projects
        .flatMap((p) =>
          p.tasks
            .filter((t) => t.assigneeId === currentUser.id)
            .map((t) => ({ ...t, project: p, isDone: isDoneColumnId(p, t.columnId) }))
        )
        .sort((a, b) => PRIORITY_META[a.priority].order - PRIORITY_META[b.priority].order),
    [projects, currentUser.id]
  );

  const openTasks = useMemo(() => myTasks.filter((t) => !t.isDone), [myTasks]);
  const visibleTasks = showCompleted ? myTasks : openTasks;

  const myTimeLogs = useMemo(() => {
    const all = projects
      .flatMap((p) =>
        p.tasks.flatMap((t) =>
          (t.timeLogs || [])
            .filter((l) => l.userId === currentUser.id)
            .map((l) => ({ ...l, taskId: t.id, taskKey: t.key, taskTitle: t.title, projectId: p.id, projectName: p.name }))
        )
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    if (range === 'this-week') return all.filter((l) => l.date >= thisWeek.start && l.date <= thisWeek.end);
    if (range === 'last-week') return all.filter((l) => l.date >= lastWeek.start && l.date <= lastWeek.end);
    return all;
  }, [projects, currentUser.id, range, thisWeek, lastWeek]);

  const totalLogged = myTimeLogs.reduce((s, l) => s + l.hours, 0);
  const billableLogged = myTimeLogs.filter((l) => l.billable !== false).reduce((s, l) => s + l.hours, 0);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Open Assigned Tasks</div>
          <div className="text-2xl font-bold mt-1">{openTasks.length}</div>
          <div className="text-xs text-slate-400 mt-1">{myTasks.length - openTasks.length} completed total</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">
            Logged Hours ({range === 'this-week' ? thisWeek.label : range === 'last-week' ? lastWeek.label : 'All Time'})
          </div>
          <div className="text-2xl font-bold mt-1 text-indigo-600 dark:text-indigo-400">{totalLogged.toFixed(1)}h</div>
          <div className="text-xs text-slate-400 mt-1">{billableLogged.toFixed(1)}h billable</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Weekly Capacity Target</div>
          <div className="text-2xl font-bold mt-1">{currentUser.weeklyCapacity}h / wk</div>
          <div className="text-xs text-slate-400 mt-1">{currentUser.ptoDates.length} upcoming PTO day(s)</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              My Assigned Tasks
            </h3>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={showCompleted}
                onChange={(e) => setShowCompleted(e.target.checked)}
                className="rounded accent-indigo-600"
              />
              Show completed
            </label>
          </div>
          <div className="space-y-2.5">
            {visibleTasks.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No open tasks assigned to you.</div>
            ) : (
              visibleTasks.map((t) => {
                const overdue = isOverdue(t.dueDate, t.isDone);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 transition-colors flex items-center justify-between gap-3 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-400">{t.key}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                        {t.isDone && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                            Done
                          </span>
                        )}
                      </div>
                      <div className={`text-xs font-semibold mt-1 truncate ${t.isDone ? 'line-through text-slate-400' : ''}`}>
                        {t.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{t.project.name}</div>
                    </div>
                    <div className={`text-[11px] font-medium shrink-0 ${overdue ? 'text-rose-500 font-semibold' : 'text-slate-400'}`}>
                      {formatDateShort(t.dueDate)}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              My Timesheet Entries
            </h3>
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-[11px]">
              {(
                [
                  ['this-week', 'This Week'],
                  ['last-week', 'Last Week'],
                  ['all', 'All Time'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRange(id)}
                  className={`px-2.5 py-1 font-medium ${
                    range === id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {myTimeLogs.length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No time logged in this period.</div>
            ) : (
              myTimeLogs.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onOpenTask(l.projectId, l.taskId)}
                  className="w-full text-left p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 hover:border-indigo-400 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {l.taskKey} — {l.note}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>{l.projectName}</span>
                      <span>•</span>
                      <span>{formatDateShort(l.date, true)}</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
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
                  </div>
                  <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 shrink-0">
                    {l.hours}h
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
