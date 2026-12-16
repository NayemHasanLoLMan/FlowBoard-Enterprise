import { useMemo, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import type { Permissions, Project, Task, User } from '../../types';
import { diffCalendarDays, formatDateShort, isOverdue, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { computeCriticalPath } from '../../utils/scheduling';
import { IssueTypeIcon } from '../common/JiraPrimitives';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectTimelineTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onOpenTask: (taskId: string) => void;
  onRescheduleTask: (taskId: string, startDate: string, dueDate: string) => void;
}

type ZoomLevel = 'week' | 'month' | 'quarter';

const ZOOM_DAYS: Record<ZoomLevel, number> = {
  week: 14,
  month: 35,
  quarter: 90,
};

function addDays(dateStr: string, delta: number): string {
  const parts = dateStr.split('-').map(Number);
  const d = new Date(parts[0], parts[1] - 1, parts[2] + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ProjectTimelineTab({
  project,
  users,
  perms,
  onOpenTask,
  onRescheduleTask,
}: ProjectTimelineTabProps) {
  const [zoom, setZoom] = useState<ZoomLevel>('month');
  const [panOffsetDays, setPanOffsetDays] = useState(-10);
  const [showCriticalPath, setShowCriticalPath] = useState(true);
  const [groupByEpic, setGroupByEpic] = useState(true);
  const [collapsedEpics, setCollapsedEpics] = useState<Set<string>>(new Set());

  const toggleEpicCollapse = (key: string) => {
    setCollapsedEpics((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const epicGroups = useMemo(() => {
    if (!groupByEpic || project.epics.length === 0) {
      return [{ id: 'all', name: '', color: project.color, tasks: project.tasks }];
    }
    const groups: Array<{ id: string; name: string; color: string; tasks: Task[] }> = project.epics.map((ep) => ({
      id: ep.id,
      name: ep.name,
      color: ep.color,
      tasks: project.tasks.filter((t) => t.epicId === ep.id),
    }));
    const orphans = project.tasks.filter((t) => !t.epicId);
    if (orphans.length > 0) {
      groups.push({ id: 'no-epic', name: 'Issues without Epic', color: '#626F86', tasks: orphans });
    }
    return groups.filter((g) => g.tasks.length > 0);
  }, [groupByEpic, project.epics, project.tasks, project.color]);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const cpm = useMemo(() => computeCriticalPath(project.tasks), [project.tasks]);

  const totalDays = ZOOM_DAYS[zoom];
  const windowStart = useMemo(() => relDate(panOffsetDays), [panOffsetDays]);
  const windowEnd = useMemo(() => relDate(panOffsetDays + totalDays), [panOffsetDays, totalDays]);
  const todayStr = useMemo(() => relDate(0), []);

  const todayPct = useMemo(() => {
    const offset = diffCalendarDays(windowStart, todayStr);
    return (offset / totalDays) * 100;
  }, [windowStart, todayStr, totalDays]);

  const axisTicks = useMemo(() => {
    const step = zoom === 'week' ? 2 : zoom === 'month' ? 5 : 15;
    const ticks: { label: string; pct: number }[] = [];
    for (let d = 0; d <= totalDays; d += step) {
      ticks.push({
        label: formatDateShort(addDays(windowStart, d)),
        pct: (d / totalDays) * 100,
      });
    }
    return ticks;
  }, [windowStart, totalDays, zoom]);

  const getBarGeometry = (startDate: string, dueDate: string) => {
    const s = startDate || todayStr;
    const e = dueDate && diffCalendarDays(s, dueDate) >= 0 ? dueDate : addDays(s, 3);
    const startOffset = diffCalendarDays(windowStart, s);
    const endOffset = diffCalendarDays(windowStart, e) + 1;
    if (endOffset <= 0 || startOffset >= totalDays) return null; // Outside viewport cleanly
    const clampedStart = Math.max(0, startOffset);
    const clampedEnd = Math.min(totalDays, endOffset);
    const leftPct = (clampedStart / totalDays) * 100;
    const widthPct = Math.max(2.5, ((clampedEnd - clampedStart) / totalDays) * 100);
    return {
      leftPct,
      widthPct: Math.min(100 - leftPct, widthPct),
      clippedLeft: startOffset < 0,
      clippedRight: endOffset > totalDays,
    };
  };

  const shiftTask = (task: Task, deltaDays: number) => {
    if (!perms.canEditTasks) return;
    const s = task.startDate || todayStr;
    const d = task.dueDate || addDays(s, 3);
    onRescheduleTask(task.id, addDays(s, deltaDays), addDays(d, deltaDays));
  };

  const resizeTask = (task: Task, deltaDays: number) => {
    if (!perms.canEditTasks) return;
    const s = task.startDate || todayStr;
    const d = task.dueDate || addDays(s, 3);
    const nextDue = addDays(d, deltaDays);
    if (diffCalendarDays(s, nextDue) < 0) return;
    onRescheduleTask(task.id, s, nextDue);
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Schedule`}
        title="Timeline & critical path"
        subtitle={`Window ${formatDateShort(windowStart)} – ${formatDateShort(windowEnd)} • CPM duration ${cpm.projectDurationDays} days • ${cpm.criticalTaskIds.size} critical path task(s)`}
      />
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden">
        {/* Header Controls */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Calendar className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            <span>Gantt schedule</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {project.epics.length > 0 && (
              <button
                type="button"
                aria-pressed={groupByEpic}
                onClick={() => setGroupByEpic((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border ${
                  groupByEpic
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border-indigo-500/40'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500'
                }`}
              >
                Group by Epic
              </button>
            )}
            <button
              type="button"
              aria-pressed={showCriticalPath}
              onClick={() => setShowCriticalPath((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                showCriticalPath
                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500'
              }`}
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              Critical Path
            </button>

            <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs">
              {(['week', 'month', 'quarter'] as const).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`px-2.5 py-1.5 capitalize font-medium ${
                    zoom === z
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {z}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Pan timeline backward"
                onClick={() => setPanOffsetDays((d) => d - 7)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPanOffsetDays(-10)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Pan timeline forward"
                onClick={() => setPanOffsetDays((d) => d + 7)}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Axis Row */}
            <div className="grid grid-cols-12 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-[11px] font-semibold text-slate-500">
              <div className="col-span-4 px-4 py-2.5 border-r border-slate-200 dark:border-slate-800">
                Task / Milestone &amp; Dependencies
              </div>
              <div className="col-span-8 relative h-9">
                {axisTicks.map((t, idx) => (
                  <span
                    key={idx}
                    className="absolute top-2.5 text-[10px] -translate-x-1/2 whitespace-nowrap"
                    style={{ left: `${t.pct}%` }}
                  >
                    {t.label}
                  </span>
                ))}
              </div>
            </div>

            {/* Milestones */}
            {project.milestones.map((m) => {
              const offsetDays = diffCalendarDays(windowStart, m.dueDate);
              const inWindow = offsetDays >= 0 && offsetDays <= totalDays;
              const pct = (offsetDays / totalDays) * 100;
              const overdue = isOverdue(m.dueDate, m.completed);
              return (
                <div key={m.id} className="grid grid-cols-12 border-b border-slate-100 dark:border-slate-800/70 bg-amber-50/30 dark:bg-amber-500/5">
                  <div className="col-span-4 px-4 py-2.5 border-r border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className={`truncate ${m.completed ? 'line-through text-slate-400' : 'text-amber-700 dark:text-amber-300'}`}>
                      ◆ {m.title}
                    </span>
                    <span className={`text-[10px] shrink-0 ${overdue ? 'text-rose-600' : 'text-slate-400'}`}>
                      {formatDateShort(m.dueDate)}
                    </span>
                  </div>
                  <div className="col-span-8 relative h-10 overflow-hidden">
                    {todayPct >= 0 && todayPct <= 100 && (
                      <div className="absolute inset-y-0 w-px bg-rose-500/70" style={{ left: `${todayPct}%` }} />
                    )}
                    {inWindow && (
                      <div
                        title={`${m.title} (${formatDateShort(m.dueDate, true)}) — ${m.completed ? 'Completed' : 'Pending'}`}
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rotate-45 shadow-sm ${
                          m.completed ? 'bg-emerald-500' : overdue ? 'bg-rose-500' : 'bg-amber-500'
                        }`}
                        style={{ left: `${pct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {/* Task Bars (optionally grouped under collapsible Jira Epics) */}
            {epicGroups.map((grp) => {
              const isCollapsed = collapsedEpics.has(grp.id);
              const epicStart = grp.tasks.reduce((min, t) => (!min || (t.startDate && t.startDate < min) ? t.startDate : min), '');
              const epicEnd = grp.tasks.reduce((max, t) => (!max || (t.dueDate && t.dueDate > max) ? t.dueDate : max), '');
              const epicGeom = grp.name && epicStart && epicEnd ? getBarGeometry(epicStart, epicEnd) : null;

              return (
                <div key={grp.id}>
                  {grp.name && (
                    <div className="grid grid-cols-12 border-b border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-950">
                      <button
                        type="button"
                        onClick={() => toggleEpicCollapse(grp.id)}
                        className="col-span-4 px-3 py-2 border-r border-slate-200 dark:border-slate-700 flex items-center gap-2 text-left text-xs font-bold"
                      >
                        {isCollapsed ? <ChevronRight className="w-3.5 h-3.5 text-slate-400" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-400" />}
                        <span className="w-2.5 h-2.5 rounded shrink-0" style={{ backgroundColor: grp.color }} />
                        <span className="truncate">{grp.name}</span>
                        <span className="text-[10px] font-mono text-slate-400 ml-auto">{grp.tasks.length}</span>
                      </button>
                      <div className="col-span-8 relative h-9 overflow-hidden">
                        {todayPct >= 0 && todayPct <= 100 && (
                          <div className="absolute inset-y-0 w-px bg-rose-500/70" style={{ left: `${todayPct}%` }} />
                        )}
                        {epicGeom && (
                          <div
                            className="absolute top-2.5 h-4 rounded-md opacity-80"
                            style={{ left: `${epicGeom.leftPct}%`, width: `${epicGeom.widthPct}%`, backgroundColor: grp.color }}
                            title={`${grp.name}: ${formatDateShort(epicStart)} → ${formatDateShort(epicEnd)}`}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {!isCollapsed &&
                    grp.tasks.map((t) => {
                      const geom = getBarGeometry(t.startDate, t.dueDate);
                      const assignee = userMap.get(t.assigneeId);
                      const isDone = isDoneColumnId(project, t.columnId);
                      const isCritical = showCriticalPath && cpm.criticalTaskIds.has(t.id) && !isDone;
                      const slack = cpm.slackByTaskId.get(t.id) ?? 0;

                      return (
                        <div
                          key={t.id}
                          className="grid grid-cols-12 border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <div className="col-span-4 px-4 py-2.5 border-r border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenTask(t.id)}
                              className="text-left min-w-0 flex-1 focus:outline-none focus:underline"
                            >
                              <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                                <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                                <span>{t.key}: {t.title}</span>
                                {isCritical && (
                                  <span className="text-[9px] font-bold px-1 py-0.2 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 shrink-0">
                                    CPM
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {formatDateShort(t.startDate)} → {formatDateShort(t.dueDate)}
                                {t.blockedBy.length > 0 && ` • Dep: ${t.blockedBy.join(', ')}`}
                                {!isCritical && slack > 0 && ` • Slack ${slack}d`}
                              </div>
                            </button>

                            {perms.canEditTasks && (
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => shiftTask(t, -1)}
                                  aria-label={`Shift ${t.key} earlier by 1 day`}
                                  title="Shift -1d"
                                  className="px-1.5 py-0.5 text-[10px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  ←
                                </button>
                                <button
                                  type="button"
                                  onClick={() => shiftTask(t, 1)}
                                  aria-label={`Shift ${t.key} later by 1 day`}
                                  title="Shift +1d"
                                  className="px-1.5 py-0.5 text-[10px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  →
                                </button>
                                <button
                                  type="button"
                                  onClick={() => resizeTask(t, 1)}
                                  aria-label={`Extend ${t.key} duration by 1 day`}
                                  title="Extend +1d"
                                  className="px-1.5 py-0.5 text-[10px] rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  +1d
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="col-span-8 relative h-12 overflow-hidden">
                            {todayPct >= 0 && todayPct <= 100 && (
                              <div className="absolute inset-y-0 w-px bg-rose-500/70" style={{ left: `${todayPct}%` }} />
                            )}
                            {geom ? (
                              <button
                                type="button"
                                onClick={() => onOpenTask(t.id)}
                                className={`absolute top-2.5 h-7 rounded-md px-2 flex items-center justify-between text-[11px] font-semibold text-white shadow-xs hover:brightness-110 transition-colors overflow-hidden ${
                                  isCritical ? 'ring-2 ring-rose-400' : ''
                                }`}
                                style={{
                                  left: `${geom.leftPct}%`,
                                  width: `${geom.widthPct}%`,
                                  backgroundColor: isDone ? '#22A06B' : isCritical ? '#E2483D' : grp.color,
                                }}
                              >
                                <span className="truncate">{t.key}</span>
                                <span className="text-[10px] opacity-90 shrink-0 ml-1">{assignee?.initials || '?'}</span>
                              </button>
                            ) : (
                              <span className="absolute inset-0 flex items-center justify-center text-[10px] text-slate-400 italic">
                                Outside current date window ({formatDateShort(t.startDate)} – {formatDateShort(t.dueDate)})
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
