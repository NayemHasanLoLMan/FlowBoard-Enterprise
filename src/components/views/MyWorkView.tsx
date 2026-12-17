import { useMemo, useState } from 'react';
import { CheckSquare, Clock } from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { Project, User } from '../../types';
import { formatDateShort, getWeekBounds, isOverdue } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { EmptyState, PageHeader, SegmentedControl } from '../common/UIPrimitives';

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

  const activeTimeLogs = myTimeLogs.filter((l) => l.status !== 'rejected');
  const totalLogged = activeTimeLogs.reduce((s, l) => s + l.hours, 0);
  const billableLogged = activeTimeLogs.filter((l) => l.billable !== false).reduce((s, l) => s + l.hours, 0);

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker="Personal focus"
        title="My work & time"
        subtitle="Assigned tasks ordered by priority alongside your weekly billable timesheet"
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 fb-stagger">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Open assigned tasks</div>
          <div className="text-[28px] leading-none font-medium tabular-nums text-slate-900 dark:text-slate-50 mt-2.5">
            {openTasks.length}
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">{myTasks.length - openTasks.length} completed total</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Logged hours ({range === 'this-week' ? thisWeek.label : range === 'last-week' ? lastWeek.label : 'All time'})
          </div>
          <div className="text-[28px] leading-none font-medium tabular-nums text-indigo-600 dark:text-indigo-400 mt-2.5">
            {totalLogged.toFixed(1)}h
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">{billableLogged.toFixed(1)}h billable</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">Weekly capacity target</div>
          <div className="text-[28px] leading-none font-medium tabular-nums text-slate-900 dark:text-slate-50 mt-2.5">
            {currentUser.weeklyCapacity}h
          </div>
          <div className="text-xs text-slate-400 mt-2 tabular-nums">{currentUser.ptoDates.length} upcoming PTO day(s)</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-indigo-500" strokeWidth={1.6} aria-hidden="true" />
              Assigned tasks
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
          <div className="space-y-2">
            {visibleTasks.length === 0 ? (
              <EmptyState
                compact
                illustration="tasks"
                title="All caught up"
                description="No open tasks are assigned to you right now."
              />
            ) : (
              visibleTasks.map((t) => {
                const overdue = isOverdue(t.dueDate, t.isDone);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onOpenTask(t.project.id, t.id)}
                    className="w-full text-left p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 fb-card-interactive flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="fb-ledger-stamp">{t.key}</span>
                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                          {PRIORITY_META[t.priority].label}
                        </span>
                        {t.isDone && (
                          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                            Done
                          </span>
                        )}
                      </div>
                      <div className={`text-[13px] font-medium mt-1 truncate ${t.isDone ? 'line-through text-slate-400' : 'text-slate-900 dark:text-slate-100'}`}>
                        {t.title}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">{t.project.name}</div>
                    </div>
                    <div className={`font-mono text-xs tabular-nums shrink-0 ${overdue ? 'text-rose-500 font-medium' : 'text-slate-400'}`}>
                      {formatDateShort(t.dueDate)}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-500" strokeWidth={1.6} aria-hidden="true" />
              Timesheet entries
            </h3>
            <SegmentedControl
              ariaLabel="Timesheet date range"
              value={range}
              onChange={setRange}
              options={[
                { value: 'this-week', label: 'This week' },
                { value: 'last-week', label: 'Last week' },
                { value: 'all', label: 'All' },
              ]}
            />
          </div>

          <div className="space-y-2">
            {myTimeLogs.length === 0 ? (
              <EmptyState
                compact
                illustration="calendar"
                title="No time logged yet"
                description="Start a task timer or add manual work hours inside any task inspector."
              />
            ) : (
              myTimeLogs.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => onOpenTask(l.projectId, l.taskId)}
                  className="w-full text-left p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 fb-card-interactive flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 truncate">
                      <span className="font-mono text-xs text-slate-400 mr-1.5">{l.taskKey}</span>
                      {l.note}
                    </div>
                    <div className="font-mono text-xs text-slate-400 mt-1 flex items-center gap-2">
                      <span>{l.projectName}</span>
                      <span>•</span>
                      <span>{formatDateShort(l.date, true)}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-xs font-sans font-medium ${
                          l.status === 'approved'
                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : l.status === 'rejected'
                            ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {l.status}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-medium tabular-nums text-indigo-600 dark:text-indigo-400 shrink-0">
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
