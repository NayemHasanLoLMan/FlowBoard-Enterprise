import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Layers,
  Play,
  Plus,
  Trash2,
  TrendingDown,
} from 'lucide-react';
import type { Permissions, Project, Sprint, User } from '../../types';
import { diffCalendarDays, formatDateShort, parseLocalDate, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { IssueTypeIcon, PriorityIcon, StatusLozenge } from '../common/JiraPrimitives';

interface ProjectSprintsTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onCreateSprint: (payload: { name: string; goal: string; startDate: string; endDate: string; capacityPoints: number }) => Promise<void>;
  onUpdateSprint: (
    sprintId: string,
    patch: {
      name?: string;
      goal?: string;
      startDate?: string;
      endDate?: string;
      capacityPoints?: number;
      status?: Sprint['status'];
      closeOtherActive?: boolean;
      carryOverToSprintId?: string | null;
    }
  ) => Promise<void>;
  onDeleteSprint: (sprintId: string) => Promise<void>;
  onAssignTaskSprint: (taskId: string, sprintId: string | null) => Promise<void>;
  onOpenTask: (taskId: string) => void;
}

export function ProjectSprintsTab({
  project,
  users,
  perms,
  onCreateSprint,
  onUpdateSprint,
  onDeleteSprint,
  onAssignTaskSprint,
  onOpenTask,
}: ProjectSprintsTabProps) {
  const defaultSprint = project.sprints.find((s) => s.status === 'active') || project.sprints[0];
  const [selectedSprintId, setSelectedSprintId] = useState<string>(defaultSprint?.id || '');
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [startDate, setStartDate] = useState(() => relDate(0));
  const [endDate, setEndDate] = useState(() => relDate(14));
  const [capacity, setCapacity] = useState('24');
  const [epicFilter, setEpicFilter] = useState<string>('all');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const selectedSprint = project.sprints.find((s) => s.id === selectedSprintId) || defaultSprint;

  const matchesEpic = (epicId?: string) =>
    epicFilter === 'all' ? true : epicFilter === 'none' ? !epicId : epicId === epicFilter;

  const backlogTasks = useMemo(
    () => project.tasks.filter((t) => !t.sprintId && !isDoneColumnId(project, t.columnId) && matchesEpic(t.epicId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, epicFilter]
  );

  const sprintTasks = useMemo(
    () => (selectedSprint ? project.tasks.filter((t) => t.sprintId === selectedSprint.id && matchesEpic(t.epicId)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.tasks, selectedSprint, epicFilter]
  );

  const committedPoints = sprintTasks.reduce((s, t) => s + (t.storyPoints || 0), 0);
  const donePoints = sprintTasks
    .filter((t) => isDoneColumnId(project, t.columnId))
    .reduce((s, t) => s + (t.storyPoints || 0), 0);

  // Historical daily burndown derived from actual task completion dates (completedAt)
  const burndown = useMemo(() => {
    if (!selectedSprint || committedPoints === 0) return null;
    const totalDays = Math.max(1, diffCalendarDays(selectedSprint.startDate, selectedSprint.endDate));
    const sprintStartDate = parseLocalDate(selectedSprint.startDate);
    if (!sprintStartDate) return null;

    const todayStr = relDate(0);
    const todayOffset =
      selectedSprint.status === 'completed'
        ? totalDays
        : Math.max(0, Math.min(totalDays, diffCalendarDays(selectedSprint.startDate, todayStr)));

    const points: { day: number; ideal: number; actual: number | null }[] = [];
    for (let d = 0; d <= totalDays; d++) {
      const ideal = Math.max(0, committedPoints - (committedPoints * d) / totalDays);
      let actual: number | null = null;
      if (d <= todayOffset) {
        const dayYmd = relDate(d, sprintStartDate);
        let remainingOnDay = committedPoints;
        for (const t of sprintTasks) {
          if (!isDoneColumnId(project, t.columnId)) continue;
          // Use exact completedAt date when recorded; legacy done tasks without completedAt count on their dueDate (clamped to sprint)
          const doneDate = t.completedAt || t.dueDate || selectedSprint.startDate;
          if (diffCalendarDays(doneDate, dayYmd) >= 0) {
            remainingOnDay -= t.storyPoints || 0;
          }
        }
        actual = Math.max(0, remainingOnDay);
      }
      points.push({ day: d, ideal, actual });
    }
    return { totalDays, points, maxPts: Math.max(committedPoints, selectedSprint.capacityPoints || 1) };
  }, [selectedSprint, committedPoints, sprintTasks, project]);

  const startEdit = (sp: Sprint) => {
    setEditingId(sp.id);
    setName(sp.name);
    setGoal(sp.goal);
    setStartDate(sp.startDate);
    setEndDate(sp.endDate);
    setCapacity(String(sp.capacityPoints || 20));
    setShowCreate(false);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const capNum = Math.max(1, parseInt(capacity, 10) || 20);
    if (editingId) {
      await onUpdateSprint(editingId, { name: name.trim(), goal: goal.trim(), startDate, endDate, capacityPoints: capNum });
      setEditingId(null);
    } else {
      await onCreateSprint({ name: name.trim(), goal: goal.trim(), startDate, endDate, capacityPoints: capNum });
      setShowCreate(false);
    }
    setName('');
    setGoal('');
  };

  const plannedNextSprint = project.sprints.find((s) => s.status === 'planned' && s.id !== selectedSprint?.id);

  return (
    <div className="p-4 lg:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header & Sprint Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-500" aria-hidden="true" />
            Sprint Planning, Capacity &amp; Daily Burndown
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Plan cycles, drag/assign backlog tasks into sprints, track capacity, and monitor daily remaining story points.
          </p>
        </div>
        {perms.canManageSprints && (
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setName(`Sprint ${project.sprints.length + 1}`);
              setGoal('');
              setStartDate(relDate(0));
              setEndDate(relDate(14));
              setCapacity('24');
              setShowCreate((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Create Sprint
          </button>
        )}
      </div>

      {/* Create / Edit Sprint Form */}
      {(showCreate || editingId) && perms.canManageSprints && (
        <form
          onSubmit={handleSaveForm}
          className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/40 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Sprint Name</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Sprint Goal</label>
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Ship key milestone..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Start Date</label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">End Date</label>
            <input
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div className="flex flex-col justify-between">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Capacity (pts)</label>
              <input
                type="number"
                min={1}
                max={500}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-5 flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setEditingId(null);
              }}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700"
            >
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
              {editingId ? 'Save Changes' : 'Create Sprint'}
            </button>
          </div>
        </form>
      )}

      {/* Jira Epic Filter Rail + Sprint Pills Bar */}
      {project.epics.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">Epics:</span>
          <button
            type="button"
            onClick={() => setEpicFilter('all')}
            className={`px-2.5 py-1 rounded-[3px] font-semibold border ${
              epicFilter === 'all'
                ? 'bg-[#E9F2FF] dark:bg-[#1C2B41] text-[#0055CC] dark:text-[#579DFF] border-[#85B8FF]'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            All Epics
          </button>
          {project.epics.map((ep) => (
            <button
              key={ep.id}
              type="button"
              onClick={() => setEpicFilter((prev) => (prev === ep.id ? 'all' : ep.id))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] font-semibold border ${
                epicFilter === ep.id
                  ? 'bg-[#E9F2FF] dark:bg-[#1C2B41] text-[#0055CC] dark:text-[#579DFF] border-[#85B8FF]'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span className="w-2 h-2 rounded-[2px]" style={{ backgroundColor: ep.color }} />
              {ep.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setEpicFilter((prev) => (prev === 'none' ? 'all' : 'none'))}
            className={`px-2.5 py-1 rounded-[3px] font-medium border ${
              epicFilter === 'none'
                ? 'bg-[#E9F2FF] dark:bg-[#1C2B41] text-[#0055CC] dark:text-[#579DFF] border-[#85B8FF]'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500'
            }`}
          >
            Issues without Epic
          </button>
        </div>
      )}

      {/* Sprint Pills Bar */}
      <div className="flex flex-wrap gap-2">
        {project.sprints.map((s) => {
          const isSel = selectedSprint?.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedSprintId(s.id)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                isSel
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-400'
              }`}
            >
              <span>{s.name}</span>
              <span
                className={`text-[10px] uppercase px-1.5 py-0.5 rounded ${
                  isSel
                    ? 'bg-white/20 text-white'
                    : s.status === 'active'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : s.status === 'completed'
                    ? 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'
                }`}
              >
                {s.status}
              </span>
            </button>
          );
        })}
      </div>

      {selectedSprint ? (
        <>
          {/* Selected Sprint Header + Burndown Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold">{selectedSprint.name}</h3>
                    <div className="text-xs text-slate-400">
                      {formatDateShort(selectedSprint.startDate, true)} → {formatDateShort(selectedSprint.endDate, true)}
                    </div>
                  </div>
                  {perms.canManageSprints && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(selectedSprint)}
                        aria-label={`Edit ${selectedSprint.name}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-indigo-600"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {sprintTasks.length === 0 && (
                        <button
                          type="button"
                          onClick={() => void onDeleteSprint(selectedSprint.id)}
                          aria-label={`Delete empty sprint ${selectedSprint.name}`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {selectedSprint.goal || 'No sprint goal specified.'}
                </p>

                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">Committed vs Team Capacity</span>
                    <span
                      className={`font-mono font-bold ${
                        committedPoints > (selectedSprint.capacityPoints || 20) ? 'text-rose-600' : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {committedPoints} / {selectedSprint.capacityPoints || 20} pts
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        committedPoints > (selectedSprint.capacityPoints || 20) ? 'bg-rose-500' : 'bg-indigo-600'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.round((committedPoints / Math.max(1, selectedSprint.capacityPoints || 20)) * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Completed: <strong className="text-emerald-600">{donePoints} pts</strong> • Remaining:{' '}
                    <strong>{Math.max(0, committedPoints - donePoints)} pts</strong>
                  </div>
                </div>
              </div>

              {perms.canManageSprints && (
                <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {selectedSprint.status === 'planned' && (
                    <button
                      type="button"
                      onClick={() => void onUpdateSprint(selectedSprint.id, { status: 'active' })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                    >
                      <Play className="w-3.5 h-3.5" /> Start Sprint
                    </button>
                  )}
                  {selectedSprint.status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        void onUpdateSprint(selectedSprint.id, {
                          status: 'completed',
                          carryOverToSprintId: plannedNextSprint?.id ?? null,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete Sprint{' '}
                      {plannedNextSprint ? `(Carry unfinished → ${plannedNextSprint.name})` : '(Move unfinished → Backlog)'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Real SVG Daily Burndown Chart */}
            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-bold flex items-center gap-2">
                  <TrendingDown className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                  Daily Sprint Burndown (Remaining Story Points)
                </h4>
                <div className="flex items-center gap-3 text-[11px] text-slate-400">
                  <span className="flex items-center gap-1">
                    <span className="w-3 h-0.5 bg-slate-400 inline-block" /> Ideal
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-3 h-0.5 bg-indigo-600 inline-block" /> Actual
                  </span>
                </div>
              </div>

              {burndown ? (
                <svg viewBox="0 0 520 190" className="w-full h-44" role="img" aria-label="Sprint burndown chart">
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = 160 - frac * 140;
                    const labelVal = Math.round(frac * burndown.maxPts);
                    return (
                      <g key={frac}>
                        <line x1="36" y1={y} x2="505" y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeDasharray="3 3" />
                        <text x="6" y={y + 4} className="fill-slate-400 text-[10px] font-mono">{labelVal}</text>
                      </g>
                    );
                  })}
                  {/* Ideal Line */}
                  <polyline
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    points={burndown.points
                      .map((pt) => {
                        const x = 36 + (pt.day / burndown.totalDays) * 469;
                        const y = 160 - (pt.ideal / burndown.maxPts) * 140;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  {/* Actual Burndown */}
                  <polyline
                    fill="none"
                    stroke="#4f46e5"
                    strokeWidth="3"
                    points={burndown.points
                      .filter((pt) => pt.actual !== null)
                      .map((pt) => {
                        const x = 36 + (pt.day / burndown.totalDays) * 469;
                        const y = 160 - ((pt.actual ?? 0) / burndown.maxPts) * 140;
                        return `${x},${y}`;
                      })
                      .join(' ')}
                  />
                  <text x="36" y="180" className="fill-slate-400 text-[10px]">Day 0 ({formatDateShort(selectedSprint.startDate)})</text>
                  <text x="415" y="180" className="fill-slate-400 text-[10px]">End ({formatDateShort(selectedSprint.endDate)})</text>
                </svg>
              ) : (
                <div className="h-44 flex items-center justify-center text-xs text-slate-400">
                  Assign tasks with story points to this sprint to populate the burndown chart.
                </div>
              )}
            </div>
          </div>

          {/* Sprint Planning Split: Backlog vs Sprint Scope */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold">Product Backlog ({backlogTasks.length})</h4>
                <span className="text-[11px] text-slate-400">Click → to pull into {selectedSprint.name}</span>
              </div>
              {backlogTasks.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">No unassigned open tasks in the backlog.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] overflow-hidden">
                  {backlogTasks.map((t) => {
                    const col = project.columns.find((c) => c.id === t.columnId);
                    const epic = t.epicId ? project.epics.find((e) => e.id === t.epicId) : undefined;
                    const assignee = userMap.get(t.assigneeId);
                    return (
                      <div
                        key={t.id}
                        className="px-3 py-2 bg-white dark:bg-[#22272B] hover:bg-[#F7F8F9] dark:hover:bg-[#282E33] flex items-center justify-between gap-2 text-xs"
                      >
                        <button type="button" onClick={() => onOpenTask(t.id)} className="text-left min-w-0 flex-1 flex items-center gap-2 hover:text-[#0C66E4]">
                          <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                          <span className="font-mono text-slate-400 shrink-0">{t.key}</span>
                          <span className="font-medium truncate">{t.title}</span>
                          {epic && (
                            <span className="hidden sm:inline text-[9px] font-bold uppercase px-1.5 py-0.2 rounded-[3px] text-white shrink-0" style={{ backgroundColor: epic.color }}>
                              {epic.name}
                            </span>
                          )}
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusLozenge category={col?.category || 'todo'} label={col?.name || 'To Do'} />
                          <PriorityIcon priority={t.priority} />
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-[#DFE1E6] dark:bg-[#2C333A]">{t.storyPoints}</span>
                          <span title={assignee?.name} className={`w-5 h-5 rounded-full ${assignee?.color || 'bg-slate-500'} text-white text-[9px] font-bold flex items-center justify-center`}>
                            {assignee?.initials || '?'}
                          </span>
                          {perms.canEditTasks && (
                            <button
                              type="button"
                              onClick={() => void onAssignTaskSprint(t.id, selectedSprint.id)}
                              aria-label={`Add ${t.key} to ${selectedSprint.name}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold"
                            >
                              Add <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold">{selectedSprint.name} Scope ({sprintTasks.length} tasks • {committedPoints} pts)</h4>
              </div>
              {sprintTasks.length === 0 ? (
                <div className="text-xs text-slate-400 py-8 text-center">No tasks committed to this sprint yet.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-[#DCDFE4] dark:border-[#38414A] rounded-[4px] overflow-hidden">
                  {sprintTasks.map((t) => {
                    const done = isDoneColumnId(project, t.columnId);
                    const col = project.columns.find((c) => c.id === t.columnId);
                    const assignee = userMap.get(t.assigneeId);
                    return (
                      <div
                        key={t.id}
                        className="px-3 py-2 bg-white dark:bg-[#22272B] hover:bg-[#F7F8F9] dark:hover:bg-[#282E33] flex items-center justify-between gap-2 text-xs"
                      >
                        <button type="button" onClick={() => onOpenTask(t.id)} className="text-left min-w-0 flex-1 flex items-center gap-2 hover:text-[#0C66E4]">
                          <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                          <span className="font-mono text-slate-400 shrink-0">{t.key}</span>
                          <span className={`font-medium truncate ${done ? 'line-through text-slate-400' : ''}`}>
                            {t.title}
                          </span>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusLozenge category={col?.category || 'todo'} label={col?.name || 'To Do'} />
                          <PriorityIcon priority={t.priority} />
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-[#DFE1E6] dark:bg-[#2C333A]">{t.storyPoints}</span>
                          <span title={assignee?.name} className={`w-5 h-5 rounded-full ${assignee?.color || 'bg-slate-500'} text-white text-[9px] font-bold flex items-center justify-center`}>
                            {assignee?.initials || '?'}
                          </span>
                          {perms.canEditTasks && !done && (
                            <button
                              type="button"
                              onClick={() => void onAssignTaskSprint(t.id, null)}
                              aria-label={`Remove ${t.key} back to Backlog`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-[3px] border border-[#DCDFE4] dark:border-[#38414A] hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                            >
                              <ArrowLeft className="w-3 h-3" /> Backlog
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-xs text-slate-400">
          No sprints created yet. Create your first sprint above to plan work cycles and view burndown charts.
        </div>
      )}
    </div>
  );
}
