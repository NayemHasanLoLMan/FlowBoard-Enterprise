import React, { useId, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Flag, Layers, Play, Plus, Trash2 } from 'lucide-react';
import type { HealthStatus, Permissions, Project, ProjectFinancials } from '../../types';
import { formatCurrency, formatDateShort, isOverdue, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';

interface ProjectOverviewTabProps {
  project: Project;
  financials: ProjectFinancials;
  perms: Permissions;
  onToggleMilestone: (id: string, completed: boolean) => void;
  onAddMilestone: (title: string, dueDate: string) => void;
  onDeleteMilestone: (id: string) => void;
  onUpdateHealth: (health: HealthStatus) => void;
  onCreateSprint: (payload: { name: string; goal: string; startDate: string; endDate: string }) => void;
  onUpdateSprintStatus: (sprintId: string, status: 'planned' | 'active' | 'completed') => void;
}

export function ProjectOverviewTab({
  project,
  financials,
  perms,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
  onUpdateHealth,
  onCreateSprint,
  onUpdateSprintStatus,
}: ProjectOverviewTabProps) {
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState(() => relDate(14));
  const [showSprintForm, setShowSprintForm] = useState(false);
  const [sprintName, setSprintName] = useState('');
  const [sprintGoal, setSprintGoal] = useState('');
  const [sprintStart, setSprintStart] = useState(() => relDate(0));
  const [sprintEnd, setSprintEnd] = useState(() => relDate(14));

  const healthId = useId();
  const mTitleId = useId();
  const mDueId = useId();

  const metrics = useMemo(() => {
    const doneTasks = project.tasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
    const pct = project.tasks.length ? Math.round((doneTasks / project.tasks.length) * 100) : 0;
    const openIssues = project.issues.filter((i) => i.status !== 'Resolved').length;
    const sortedMilestones = [...project.milestones].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    const nextMilestone = sortedMilestones.find((m) => !m.completed);

    const colDistribution = project.columns.map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      count: project.tasks.filter((t) => t.columnId === c.id).length,
    }));

    const sprintVelocity = project.sprints.map((s) => {
      const sTasks = project.tasks.filter((t) => t.sprintId === s.id);
      const committed = sTasks.reduce((acc, t) => acc + (t.storyPoints || 0), 0);
      const completed = sTasks
        .filter((t) => isDoneColumnId(project, t.columnId))
        .reduce((acc, t) => acc + (t.storyPoints || 0), 0);
      return { sprint: s, committed, completed };
    });

    return { doneTasks, pct, openIssues, sortedMilestones, nextMilestone, colDistribution, sprintVelocity };
  }, [project]);

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDue) return;
    onAddMilestone(newTitle.trim(), newDue);
    setNewTitle('');
  };

  const handleAddSprint = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintName.trim() || !sprintStart || !sprintEnd) return;
    onCreateSprint({ name: sprintName.trim(), goal: sprintGoal.trim(), startDate: sprintStart, endDate: sprintEnd });
    setSprintName('');
    setSprintGoal('');
    setShowSprintForm(false);
  };

  const maxVel = Math.max(10, ...metrics.sprintVelocity.map((v) => Math.max(v.committed, v.completed)));

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      {/* Charter & Health */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {project.key}
            </span>
            <h2 className="text-lg font-bold">{project.name}</h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{project.charter}</p>
        </div>

        {perms.canEditProject && (
          <div className="shrink-0">
            <label htmlFor={healthId} className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Project Health
            </label>
            <select
              id={healthId}
              value={project.health}
              onChange={(e) => onUpdateHealth(e.target.value as HealthStatus)}
              className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="on-track">On Track</option>
              <option value="at-risk">At Risk</option>
              <option value="off-track">Off Track</option>
            </select>
          </div>
        )}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Completion Rate</div>
          <div className="text-2xl font-bold mt-1">{metrics.pct}%</div>
          <div className="text-xs text-slate-400 mt-1">{metrics.doneTasks} / {project.tasks.length} tasks done</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Open Issues &amp; Risks</div>
          <div className="text-2xl font-bold mt-1 text-amber-600 dark:text-amber-400">{metrics.openIssues}</div>
          <div className="text-xs text-slate-400 mt-1">{project.issues.length} total logged</div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Budget &amp; EVM CPI</div>
          {perms.canViewBudget ? (
            <>
              <div className={`text-2xl font-bold mt-1 ${financials.burnRate >= 85 ? 'text-rose-500' : ''}`}>
                {financials.burnRate}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                {formatCurrency(financials.actualSpend, project.currency)} / {formatCurrency(project.totalBudget, project.currency)} • CPI {financials.cpi.toFixed(2)}
              </div>
            </>
          ) : (
            <div className="text-xs text-slate-400 mt-2">Restricted for Viewer</div>
          )}
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="text-xs text-slate-500 font-medium">Next Milestone</div>
          <div className="text-sm font-bold mt-1.5 truncate">
            {metrics.nextMilestone ? metrics.nextMilestone.title : 'All milestones completed'}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {metrics.nextMilestone ? `Due ${formatDateShort(metrics.nextMilestone.dueDate, true)}` : '—'}
          </div>
        </div>
      </div>

      {/* Sprint Velocity Chart & Column Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-500" aria-hidden="true" />
              Sprint Cycles &amp; Velocity (Story Points)
            </h3>
            {perms.canManageSprints && (
              <button
                type="button"
                onClick={() => setShowSprintForm((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-300"
              >
                <Plus className="w-3 h-3" /> New Sprint
              </button>
            )}
          </div>

          {showSprintForm && perms.canManageSprints && (
            <form onSubmit={handleAddSprint} className="mb-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  aria-label="Sprint name"
                  value={sprintName}
                  onChange={(e) => setSprintName(e.target.value)}
                  placeholder="Sprint 16"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  aria-label="Sprint goal"
                  value={sprintGoal}
                  onChange={(e) => setSprintGoal(e.target.value)}
                  placeholder="Sprint goal..."
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="date"
                  required
                  aria-label="Sprint start date"
                  value={sprintStart}
                  onChange={(e) => setSprintStart(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  type="date"
                  required
                  aria-label="Sprint end date"
                  value={sprintEnd}
                  onChange={(e) => setSprintEnd(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowSprintForm(false)} className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
                  Cancel
                </button>
                <button type="submit" className="px-3 py-1 text-xs font-semibold rounded-lg bg-indigo-600 text-white">
                  Create
                </button>
              </div>
            </form>
          )}

          {metrics.sprintVelocity.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">No sprints configured for this project yet.</div>
          ) : (
            <div className="space-y-3">
              {metrics.sprintVelocity.map(({ sprint, committed, completed }) => (
                <div key={sprint.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold truncate">{sprint.name}</span>
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase ${
                            sprint.status === 'active'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : sprint.status === 'completed'
                              ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                          }`}
                        >
                          {sprint.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatDateShort(sprint.startDate)} – {formatDateShort(sprint.endDate)} {sprint.goal && `• ${sprint.goal}`}
                      </div>
                    </div>
                    {perms.canManageSprints && sprint.status === 'planned' && (
                      <button
                        type="button"
                        onClick={() => onUpdateSprintStatus(sprint.id, 'active')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-semibold shrink-0"
                      >
                        <Play className="w-2.5 h-2.5" /> Start
                      </button>
                    )}
                    {perms.canManageSprints && sprint.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => onUpdateSprintStatus(sprint.id, 'completed')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold shrink-0"
                      >
                        <CheckCircle2 className="w-2.5 h-2.5" /> Complete
                      </button>
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Completed vs Committed</span>
                      <span className="font-mono font-semibold">{completed} / {committed} pts</span>
                    </div>
                    <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                      <div
                        className="h-full bg-indigo-300 dark:bg-indigo-500/40 absolute left-0 top-0"
                        style={{ width: `${Math.round((committed / maxVel) * 100)}%` }}
                      />
                      <div
                        className="h-full bg-emerald-500 absolute left-0 top-0"
                        style={{ width: `${Math.round((completed / maxVel) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Workflow Distribution & Epics */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold mb-3">Workflow Stage Distribution</h3>
            <div className="space-y-2.5">
              {metrics.colDistribution.map((col) => {
                const barPct = project.tasks.length ? Math.round((col.count / project.tasks.length) * 100) : 0;
                return (
                  <div key={col.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 font-medium">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                        {col.name}
                      </span>
                      <span className="font-mono text-slate-500">{col.count} ({barPct}%)</span>
                    </div>
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${barPct}%`, backgroundColor: col.color }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {project.epics.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-bold mb-2.5">Strategic Epics</h3>
              <div className="space-y-2">
                {project.epics.map((ep) => {
                  const epTasks = project.tasks.filter((t) => t.epicId === ep.id);
                  const epDone = epTasks.filter((t) => isDoneColumnId(project, t.columnId)).length;
                  const epPct = epTasks.length ? Math.round((epDone / epTasks.length) * 100) : 0;
                  return (
                    <div key={ep.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: ep.color }} />
                          {ep.name}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500">{epDone}/{epTasks.length} ({epPct}%)</span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{ep.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Milestones */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <h3 className="text-sm font-bold flex items-center gap-2 mb-4">
          <Flag className="w-4 h-4 text-indigo-500" aria-hidden="true" />
          Delivery Milestones &amp; Key Gates
        </h3>
        <div className="space-y-2.5 mb-4">
          {metrics.sortedMilestones.map((m) => {
            const overdue = isOverdue(m.dueDate, m.completed);
            return (
              <div
                key={m.id}
                className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
              >
                <label className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={m.completed}
                    disabled={!perms.canEditTasks}
                    onChange={() => onToggleMilestone(m.id, !m.completed)}
                    className="w-4 h-4 rounded accent-indigo-600"
                  />
                  <span className={`text-sm font-medium truncate ${m.completed ? 'line-through text-slate-400' : ''}`}>
                    {m.title}
                  </span>
                </label>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-xs font-medium flex items-center gap-1 ${
                      overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                    {formatDateShort(m.dueDate, true)}
                    {overdue && ' (Overdue)'}
                  </span>
                  {perms.canEditProject && (
                    <button
                      type="button"
                      onClick={() => onDeleteMilestone(m.id)}
                      aria-label={`Delete milestone ${m.title}`}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {perms.canEditTasks && (
          <form onSubmit={handleAddMilestone} className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <label htmlFor={mTitleId} className="sr-only">New milestone title</label>
            <input
              id={mTitleId}
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Add milestone title..."
              className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
            <label htmlFor={mDueId} className="sr-only">Milestone due date</label>
            <input
              id={mDueId}
              type="date"
              required
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              Add Milestone
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
