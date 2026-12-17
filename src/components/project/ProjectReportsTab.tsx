import { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileCheck2, Layers, TrendingUp } from 'lucide-react';
import { api } from '../../services/api';
import type { Permissions, Project, User } from '../../types';
import { formatDateShort } from '../../utils/dates';
import { buildTraceabilityMatrix, computeCycleTimeAnalytics } from '../../utils/delivery';
import { isDoneColumnId } from '../../utils/financials';
import { IssueTypeIcon, PriorityIcon, StatusLozenge } from '../common/JiraPrimitives';
import { EmptyState, PageHeader, SegmentedControl } from '../common/UIPrimitives';

interface ProjectReportsTabProps {
  project: Project;
  users: User[];
  perms?: Permissions;
  onOpenTask: (taskId: string) => void;
}

export function ProjectReportsTab({ project, users, perms, onOpenTask }: ProjectReportsTabProps) {
  const [report, setReport] = useState<'velocity' | 'sprint' | 'cfd' | 'traceability'>('velocity');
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

  const traceabilityRows = useMemo(() => buildTraceabilityMatrix(project), [project]);
  const cycleAnalytics = useMemo(() => computeCycleTimeAnalytics(project), [project]);

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Analytics & Compliance`}
        title="Delivery reports"
        subtitle="Sprint velocity, requirements traceability, workflow distribution, and audit-ready compliance packs"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="Report type"
              value={report}
              onChange={setReport}
              options={[
                { value: 'velocity', label: 'Velocity' },
                { value: 'sprint', label: 'Sprint' },
                { value: 'cfd', label: 'Flow & mix' },
                { value: 'traceability', label: 'Traceability' },
              ]}
            />
            {perms?.canViewAuditLog && (
              <>
                <a
                  href={api.getCompliancePackUrl(project.id, 'html')}
                  download={`${project.key}-compliance-pack.html`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <FileCheck2 className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                  Compliance HTML
                </a>
                <a
                  href={api.getCompliancePackUrl(project.id, 'json')}
                  download={`${project.key}-compliance-pack.json`}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  Audit JSON
                </a>
              </>
            )}
          </div>
        }
      />

      {report === 'velocity' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 space-y-5 fb-view-enter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-indigo-500" strokeWidth={1.6} />
                Sprint velocity (committed vs completed points)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Average completed velocity:{' '}
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{avgVelocity} pts / sprint</strong>
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 dark:bg-slate-600" /> Committed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Completed
              </span>
            </div>
          </div>

          {velocityData.length === 0 ? (
            <EmptyState
              compact
              illustration="reports"
              title="No sprint velocity data yet"
              description="Create sprints and assign story points to track team throughput over time."
            />
          ) : (
            <svg viewBox="0 0 640 240" className="w-full h-60" role="img" aria-label="Sprint velocity bar chart">
              {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                const y = 195 - f * 165;
                return (
                  <g key={f}>
                    <line x1="42" y1={y} x2="620" y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeDasharray="3 3" />
                    <text x="8" y={y + 4} className="fill-slate-400 text-xs font-mono">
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
                    <rect x={centerX - barW - 3} y={195 - commH} width={barW} height={commH} rx="2" fill="#636977" />
                    <rect x={centerX + 3} y={195 - compH} width={barW} height={compH} rx="2" fill="#10b981" />
                    <text x={centerX - barW / 2 - 3} y={190 - commH} textAnchor="middle" className="fill-slate-500 text-xs font-mono">
                      {v.committed}
                    </text>
                    <text x={centerX + barW / 2 + 3} y={190 - compH} textAnchor="middle" className="fill-emerald-600 dark:fill-emerald-400 text-xs font-mono font-bold">
                      {v.completed}
                    </text>
                    <text x={centerX} y="218" textAnchor="middle" className="fill-slate-500 text-xs font-semibold">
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
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4">
            <div className="flex items-center gap-2 text-xs">
              <Layers className="w-4 h-4 text-indigo-600" />
              <label htmlFor="report-sprint-select" className="font-bold">Sprint:</label>
              <select
                id="report-sprint-select"
                value={selectedSprint?.id || ''}
                onChange={(e) => setSprintId(e.target.value)}
                className="px-2.5 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 font-semibold"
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
                Completed: <strong className="text-emerald-700 dark:text-emerald-300">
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
              { title: `Completed Issues (${sprintCompletedTasks.length})`, items: sprintCompletedTasks, accent: 'text-emerald-700 dark:text-emerald-300' },
              { title: `Incomplete / Not Completed (${sprintIncompleteTasks.length})`, items: sprintIncompleteTasks, accent: 'text-amber-600 dark:text-amber-400' },
            ].map((section) => (
              <div key={section.title} className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className={`px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 text-xs font-bold flex items-center gap-1.5 ${section.accent}`}>
                  <CheckCircle2 className="w-3.5 h-3.5" /> {section.title}
                </div>
                {section.items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">None in this sprint.</div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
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
                            <span className="font-mono font-bold text-xs">{t.storyPoints}pt</span>
                            <span className="text-xs text-slate-400 hidden sm:inline">{who?.initials}</span>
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold">Cumulative Status Distribution</h3>
            <div className="h-5 rounded-md overflow-hidden flex bg-slate-200/80 dark:bg-slate-800">
              <div className="bg-emerald-600" style={{ width: `${(statusFlow.done / statusFlow.total) * 100}%` }} title={`Done: ${statusFlow.done}`} />
              <div className="bg-indigo-600" style={{ width: `${(statusFlow.inProgress / statusFlow.total) * 100}%` }} title={`In Progress: ${statusFlow.inProgress}`} />
              <div className="bg-[#8590A2]" style={{ width: `${(statusFlow.todo / statusFlow.total) * 100}%` }} title={`To Do: ${statusFlow.todo}`} />
            </div>
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="p-3 rounded-md bg-slate-100/80 dark:bg-slate-950">
                <div className="text-xs font-bold uppercase text-slate-400">To Do</div>
                <div className="text-xl font-bold mt-1">{statusFlow.todo}</div>
              </div>
              <div className="p-3 rounded-md bg-indigo-50 dark:bg-indigo-950/60">
                <div className="text-xs font-bold uppercase text-indigo-600 dark:text-indigo-400">In Progress</div>
                <div className="text-xl font-bold mt-1 text-indigo-600 dark:text-indigo-400">{statusFlow.inProgress}</div>
              </div>
              <div className="p-3 rounded-md bg-emerald-500/12 dark:bg-emerald-500/15">
                <div className="text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">Done</div>
                <div className="text-xl font-bold mt-1 text-emerald-700 dark:text-emerald-300">{statusFlow.done}</div>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-3">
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
                    <div className="h-2 rounded-md bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-indigo-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cycle Time & Time-in-Status Analytics */}
          <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Time-in-Status &amp; Cycle-Time Analytics</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Average days items spend in each workflow stage and end-to-end delivery cycle time.
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold">
                  Avg Cycle Time: <strong className="font-mono">{cycleAnalytics.avgCycleDays}d</strong> ({cycleAnalytics.completedSample} done)
                </span>
                {cycleAnalytics.bottleneckColumn && (
                  <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                    Bottleneck: {cycleAnalytics.bottleneckColumn}
                  </span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {cycleAnalytics.columns.map((col) => {
                const maxDays = Math.max(1, ...cycleAnalytics.columns.map((c) => c.avgDays));
                const pct = Math.min(100, Math.round((col.avgDays / maxDays) * 100));
                return (
                  <div key={col.columnId} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">{col.name}</span>
                      <span className="font-mono text-slate-500">{col.taskCount} active</span>
                    </div>
                    <div className="text-lg font-mono font-bold text-slate-900 dark:text-white">{col.avgDays} days</div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {report === 'traceability' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden fb-view-enter">
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                End-to-End Requirements Traceability Matrix ({traceabilityRows.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Links every specification to acceptance criteria verification, implementation issues, Pull Requests, and RAID risks.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                {traceabilityRows.filter((r) => r.coverage === 'complete').length} complete
              </span>
              <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">
                {traceabilityRows.filter((r) => r.coverage === 'gap').length} coverage gaps
              </span>
            </div>
          </div>
          {traceabilityRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No requirements registered yet. Add specifications in the Requirements tab to populate traceability.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/60 text-left text-slate-500">
                    <th className="px-4 py-2.5 font-semibold">Requirement</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">AC Verified</th>
                    <th className="px-4 py-2.5 font-semibold">Linked Issues</th>
                    <th className="px-4 py-2.5 font-semibold">PRs</th>
                    <th className="px-4 py-2.5 font-semibold">Open Risks</th>
                    <th className="px-4 py-2.5 font-semibold">Coverage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {traceabilityRows.map((row) => (
                    <tr key={row.requirementId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">{row.key}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-100">{row.title}</span>
                      </td>
                      <td className="px-4 py-3 uppercase font-semibold text-slate-500">{row.status.replace('_', ' ')}</td>
                      <td className="px-4 py-3 font-mono">{row.acVerified}/{row.acTotal}</td>
                      <td className="px-4 py-3">
                        {row.tasks.length === 0 ? (
                          <span className="text-rose-500 italic">No linked tasks</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.tasks.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => onOpenTask(t.id)}
                                className={`px-1.5 py-0.5 rounded font-mono text-xs border ${
                                  t.done
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                                }`}
                              >
                                {t.key} {t.done ? '✓' : ''}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {row.prs.length === 0 ? '—' : row.prs.map((p) => `#${p.number} ${p.status}`).join(', ')}
                      </td>
                      <td className="px-4 py-3">
                        {row.openRisks.length === 0 ? (
                          <span className="text-emerald-600 font-semibold">None</span>
                        ) : (
                          <span className="text-rose-600 font-semibold">{row.openRisks.map((r) => r.key).join(', ')}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded font-semibold uppercase text-xs ${
                            row.coverage === 'complete'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : row.coverage === 'gap'
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                          }`}
                        >
                          {row.coverage.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
