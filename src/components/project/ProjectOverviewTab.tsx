import { useState } from 'react';
import { Plus } from 'lucide-react';
import { HEALTH_META } from '../../constants/rbac';
import type { HealthStatus, Permissions, Project, ProjectFinancials } from '../../types';
import { formatCurrency, formatDateShort, relDate } from '../../utils/dates';

interface ProjectOverviewTabProps {
  project: Project;
  financials: ProjectFinancials;
  perms: Permissions;
  onToggleMilestone: (id: string) => void;
  onAddMilestone: (title: string, dueDate: string) => void;
  onUpdateHealth: (health: HealthStatus) => void;
}

export function ProjectOverviewTab({
  project,
  financials,
  perms,
  onToggleMilestone,
  onAddMilestone,
  onUpdateHealth,
}: ProjectOverviewTabProps) {
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState(relDate(14));

  const doneColId = project.columns.find((c) => c.name.toLowerCase() === 'done')?.id;
  const doneCount = project.tasks.filter((t) => t.columnId === doneColId).length;
  const pct = project.tasks.length ? Math.round((doneCount / project.tasks.length) * 100) : 0;
  const openIssues = project.issues.filter((i) => i.status !== 'Resolved').length;
  const nextMilestone = project.milestones.find((m) => !m.completed);

  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-6">
      <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold mb-2">Project Charter</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{project.charter}</p>
        </div>
        {perms.canCreateProject && (
          <div className="shrink-0">
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Project Health
            </label>
            <select
              value={project.health}
              onChange={(e) => onUpdateHealth(e.target.value as HealthStatus)}
              className="text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 outline-none"
            >
              {(Object.keys(HEALTH_META) as HealthStatus[]).map((h) => (
                <option key={h} value={h}>
                  {HEALTH_META[h].label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Completion</p>
          <p className="text-3xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">{pct}%</p>
          <p className="text-xs text-slate-400 mt-1">
            {doneCount} of {project.tasks.length} tasks done
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Open Issues & Risks</p>
          <p className="text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1">{openIssues}</p>
          <p className="text-xs text-slate-400 mt-1">{project.issues.length} total logged</p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Budget Utilized</p>
          <p className="text-3xl font-bold mt-1">{perms.canViewBudget ? `${financials.burnRate}%` : '—'}</p>
          <p className="text-xs text-slate-400 mt-1">
            {perms.canViewBudget ? `${formatCurrency(financials.actualSpend)} spent` : 'Restricted'}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800">
          <p className="text-xs text-slate-500">Next Milestone</p>
          <p className="text-sm font-bold mt-2 truncate">{nextMilestone ? nextMilestone.title : 'All Completed'}</p>
          <p className="text-xs text-slate-400 mt-1">
            {nextMilestone ? `Due ${formatDateShort(nextMilestone.dueDate)}` : 'Great work!'}
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-4">
        <h3 className="text-sm font-bold">Project Milestones</h3>
        <div className="space-y-2.5">
          {project.milestones.length === 0 ? (
            <p className="text-xs text-slate-400">No milestones scheduled yet.</p>
          ) : (
            project.milestones.map((m) => (
              <label
                key={m.id}
                className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={m.completed}
                    disabled={!perms.canEditTasks}
                    onChange={() => onToggleMilestone(m.id)}
                    className="w-4 h-4 rounded text-indigo-600"
                  />
                  <span className={`text-sm font-medium ${m.completed ? 'line-through text-slate-400' : ''}`}>
                    {m.title}
                  </span>
                </div>
                <span className="text-xs text-slate-400">{formatDateShort(m.dueDate)}</span>
              </label>
            ))
          )}
        </div>

        {perms.canEditTasks && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTitle.trim()) return;
              onAddMilestone(newTitle.trim(), newDue);
              setNewTitle('');
            }}
            className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
          >
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Add milestone..."
              className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
            />
            <input
              type="date"
              value={newDue}
              onChange={(e) => setNewDue(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
