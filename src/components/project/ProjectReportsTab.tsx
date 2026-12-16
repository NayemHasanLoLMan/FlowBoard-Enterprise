import { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Layers, TrendingUp } from 'lucide-react';
import type { Project, User } from '../../types';
import { formatDateShort } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { IssueTypeIcon, PriorityIcon, StatusLozenge } from '../common/JiraPrimitives';

interface ProjectReportsTabProps {
  project: Project;
  users: User[];
  onOpenTask: (taskId: string) => void;
}

export function ProjectReportsTab({ project, users, onOpenTask }: ProjectReportsTabProps) {
  const [report, setReport] = useState<'velocity' | 'sprint' | 'cfd'>('velocity');
  const defaultSprintId = project.sprints.find((s) => s.status === 'active')?.id || project.sprints[0]?.id || '';
  const [sprintId, setSprintId] = useState<string>(defaultSprintId);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const velocityData = useMemo(() => {
    return project.sprints.map((s) => {
      const sTasks = project.tasks.filter((t) => t.sprintId === s.id);
      const committed = sTasks.reduce((sum, t) => sum + (t.storyPoints || 0), 0);
      const completed = sTasks
        .filter((t) => isDoneColumnId(project, t.columnId))
        .reduce((sum, t) => sum + (t.storyPoints || 0), 0);
      return { sprint: s, committed, completed };
    });
  }, [project]);

  const avgVelocity = useMemo(() => {
    const completedSprints = velocityData.filter((v) => v.sprint.status === 'completed' || v.completed > 0);
    if (completedSprints.length === 0) return 0;
    return Math.round(completedSprints.reduce((s, v) => s + v.completed, 0) / completedSprints.length);
  }, [velocityData]);

  const maxVel = Math.max(10, ...velocityData.map((v) => Math.max(v.committed, v.completed)));

  const selectedSprint = project.sprints.find((s) => s.id === sprintId) || project.sprints[0];
  const sprintCompletedTasks = useMemo(
    () => (selectedSprint ? project.tasks.filter((t) => t.sprintId === selectedSprint.id && isDoneColumnId(project, t.columnId)) : []),
    [project, selectedSprint]
  );
  const sprintIncompleteTasks = useMemo(
    () => (selectedSprint ? project.tasks.filter((t) => t.sprintId === selectedSprint.id && !isDoneColumnId(project, t.columnId)) : []),
    [project, selectedSprint]
  );

  // Workflow category & issue type breakdown for Cumulative Flow / Distribution view
  const statusFlow = useMemo(() => {
    const todo = project.tasks.filter((t) => {
      const cat = project.columns.find((c) => c.id === t.columnId)?.category;
      return cat === 'backlog' || cat === 'todo';
    }).length;
    const inProgress = project.tasks.filter((t) => {
      const cat = project.columns.find((c) => c.id === t.columnId)?.category;
      return cat === 'in_progress' || cat === 'review';
    }).length;
    const done = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
    const byType = (['epic', 'story', 'task', 'bug'] as const).map((type) => ({
      type,
      count: project.tasks.filter((t) => t.issueType === type).length,
    }));
    return { todo, inProgress, done, total: Math.max(1, project.tasks.length), byType };
  }, [project]);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-600" aria-hidden="true" />
            Agile Reports &amp; Delivery Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Jira-style Velocity Chart, Sprint Completion Report, and Cumulative Status Distribution.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-[#DCDFE4] dark:border-[#38414A] overflow-hidden text-xs">
          {(
            [
              ['velocity', 'Velocity Chart'],
              ['sprint', 'Sprint Report'],
              ['cfd', 'Cumulative Flow & Mix'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setReport(id)}
              className={`px-3 py-1.5 font-semibold ${
                report === id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {report === 'velocity' && (
        <div className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-indigo-600" />
                Velocity Chart (Committed vs Completed Story Points)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Average completed velocity: <strong className="text-slate-900 dark:text-white">{avgVelocity} pts / sprint</strong>
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[2px] bg-[#B3B9C4] dark:bg-[#454F59]" /> Commitment
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-[2px] bg-emerald-600" /> Completed
              </span>
            </div>
          </div>

          {velocityData.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">Create sprints and assign tasks to see velocity trends.</div>
          ) : (
            <svg viewBox="0 0 640 240" className="w-full h-60" role="img" aria-label="Sprint velocity bar chart">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const y = 195 - f * 165;
                return (
                  <g key={f}>
                    <line x1="42" y1={y} x2="620" y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeDasharray="3 3" />
                    <text x="8" y={y + 4} className="fill-slate-400 text-[10px] font-mono">
                      {Math.round(f * maxVel)}
                    </text>
                  </g>
                );
              })}
              {velocityData.map((v, idx) => {
                const slotW = 560 / Math.max(1, velocityData.length);
                const centerX = 52 + idx * slotW + slotW / 2;
                const barW = Math.min(34, slotW * 0.28);
                const commH = (v.committed / maxVel) * 165;
                const compH = (v.completed / maxVel) * 165;
                return (
                  <g key={v.sprint.id}>
                    <rect x={centerX - barW - 3} y={195 - commH} width={barW} height={commH} rx="2" fill="#B3B9C4" />
                    <rect x={centerX + 3} y={195 - compH} width={barW} height={compH} rx="2" fill="#22A06B" />
                    <text x={centerX - barW / 2 - 3} y={190 - commH} textAnchor="middle" className="fill-slate-500 text-[10px] font-mono">
                      {v.committed}
                    </text>
                    <text x={centerX + barW / 2 + 3} y={190 - compH} textAnchor="middle" className="fill-emerald-600 dark:fill-emerald-400 text-[10px] font-mono font-bold">
                      {v.completed}
                    </text>
                    <text x={centerX} y="218" textAnchor="middle" className="fill-slate-500 text-[11px] font-semibold">
                      {v.sprint.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      )}

      {report === 'sprint' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-4">
            <div className="flex items-center gap-2 text-xs">
              <Layers className="w-4 h-4 text-indigo-600" />
              <label htmlFor="report-sprint-select" className="font-bold">Sprint:</label>
              <select
                id="report-sprint-select"
                value={selectedSprint?.id || ''}
                onChange={(e) => setSprintId(e.target.value)}
                className="px-2.5 py-1 rounded-md border border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950 font-semibold"
              >
                {project.sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.status})
                  </option>
                ))}
              </select>
            </div>
            {selectedSprint && (
              <div className="text-xs text-slate-500">
                {formatDateShort(selectedSprint.startDate, true)} → {formatDateShort(selectedSprint.endDate, true)}
                {' • '}
                Completed: <strong className="text-[#216E4E] dark:text-[#4BCE97]">
                  {sprintCompletedTasks.reduce((s, t) => s + t.storyPoints, 0)} pts
                </strong>
                {' / '}
                Incomplete: <strong className="text-amber-600">
                  {sprintIncompleteTasks.reduce((s, t) => s + t.storyPoints, 0)} pts
                </strong>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { title: `Completed Issues (${sprintCompletedTasks.length})`, items: sprintCompletedTasks, accent: 'text-[#216E4E] dark:text-[#4BCE97]' },
              { title: `Incomplete / Not Completed (${sprintIncompleteTasks.length})`, items: sprintIncompleteTasks, accent: 'text-amber-600 dark:text-amber-400' },
            ].map((section) => (
              <div key={section.title} className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] overflow-hidden">
                <div className={`px-4 py-2.5 border-b border-[#DCDFE4] dark:border-[#38414A] bg-slate-100/80 dark:bg-slate-950 text-xs font-bold flex items-center gap-1.5 ${section.accent}`}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> {section.title}
                </div>
                {section.items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">None in this sprint.</div>
                ) : (
                  <div className="divide-y divide-[#EBECF0] dark:divide-[#2C333A]">
                    {section.items.map((t) => {
                      const col = project.columns.find((c) => c.id === t.columnId);
                      const who = userMap.get(t.assigneeId);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onOpenTask(t.id)}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-100/80 dark:hover:bg-slate-800 text-left"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                            <span className="font-mono text-slate-400 shrink-0">{t.key}</span>
                            <span className="font-medium truncate">{t.title}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <PriorityIcon priority={t.priority} />
                            <StatusLozenge category={col?.category || 'todo'} label={col?.name || 'To Do'} />
                            <span className="font-mono font-bold text-[11px]">{t.storyPoints}pt</span>
                            <span className="text-[11px] text-slate-400 hidden sm:inline">{who?.initials}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {report === 'cfd' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-5 space-y-4">
            <h3 className="text-sm font-bold">Cumulative Status Distribution</h3>
            <div className="h-5 rounded-md overflow-hidden flex bg-[#DFE1E6] dark:bg-[#2C333A]">
              <div className="bg-emerald-600" style={{ width: `${(statusFlow.done / statusFlow.total) * 100}%` }} title={`Done: ${statusFlow.done}`} />
              <div className="bg-indigo-600" style={{ width: `${(statusFlow.inProgress / statusFlow.total) * 100}%` }} title={`In Progress: ${statusFlow.inProgress}`} />
              <div className="bg-[#8590A2]" style={{ width: `${(statusFlow.todo / statusFlow.total) * 100}%` }} title={`To Do: ${statusFlow.todo}`} />
            </div>
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="p-3 rounded-md bg-slate-100/80 dark:bg-slate-950">
                <div className="text-[10px] font-bold uppercase text-slate-400">To Do</div>
                <div className="text-xl font-bold mt-1">{statusFlow.todo}</div>
              </div>
              <div className="p-3 rounded-md bg-indigo-50 dark:bg-indigo-950/60">
                <div className="text-[10px] font-bold uppercase text-[#0055CC] dark:text-indigo-400">In Progress</div>
                <div className="text-xl font-bold mt-1 text-[#0055CC] dark:text-indigo-400">{statusFlow.inProgress}</div>
              </div>
              <div className="p-3 rounded-md bg-[#DCFFF1] dark:bg-[#1C3329]">
                <div className="text-[10px] font-bold uppercase text-[#216E4E] dark:text-[#4BCE97]">Done</div>
                <div className="text-xl font-bold mt-1 text-[#216E4E] dark:text-[#4BCE97]">{statusFlow.done}</div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] p-5 space-y-3">
            <h3 className="text-sm font-bold">Issue Type Mix</h3>
            <div className="space-y-2.5 text-xs">
              {statusFlow.byType.map(({ type, count }) => {
                const pct = Math.round((count / statusFlow.total) * 100);
                return (
                  <div key={type} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 capitalize font-semibold">
                        <IssueTypeIcon type={type} className="w-3 h-3" />
                        {type}
                      </span>
                      <span className="font-mono text-slate-500">{count} ({pct}%)</span>
                    </div>
                    <div className="h-2 rounded-md bg-[#F1F2F4] dark:bg-[#2C333A] overflow-hidden">
                      <div className="h-full bg-indigo-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
