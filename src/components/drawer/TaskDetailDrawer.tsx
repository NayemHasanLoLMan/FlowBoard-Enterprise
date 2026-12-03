import { useEffect, useState } from 'react';
import { Clock, Link2, Play, Square, Tag, Trash2, X } from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { ActiveTimer, Permissions, PriorityId, Project, Task, User } from '../../types';
import { relDate } from '../../utils/dates';

interface TaskDetailDrawerProps {
  project: Project;
  task: Task | undefined;
  users: User[];
  currentUser: User;
  perms: Permissions;
  activeTimer: ActiveTimer | null;
  onStartTimer: (task: Task) => void;
  onStopTimer: () => void;
  onClose: () => void;
  onUpdateTask: (task: Task) => void;
  onDeleteTask: (taskId: string) => void;
  addToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

export function TaskDetailDrawer({
  project,
  task,
  users,
  currentUser,
  perms,
  activeTimer,
  onStartTimer,
  onStopTimer,
  onClose,
  onUpdateTask,
  onDeleteTask,
  addToast,
}: TaskDetailDrawerProps) {
  const [newSub, setNewSub] = useState('');
  const [newComment, setNewComment] = useState('');
  const [manualHours, setManualHours] = useState('');
  const [newTag, setNewTag] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!task) return null;

  const isTrackingThis = activeTimer?.taskId === task.id;
  const totalLogged = (task.timeLogs || []).reduce((s, l) => s + l.hours, 0);
  const otherTasks = project.tasks.filter((t) => t.id !== task.id);

  const toggleDependency = (depKey: string) => {
    if (!perms.canEditTasks) return;
    const exists = (task.blockedBy || []).includes(depKey);
    const next = exists ? task.blockedBy.filter((k) => k !== depKey) : [...(task.blockedBy || []), depKey];
    onUpdateTask({ ...task, blockedBy: next });
  };

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTag.trim();
    if (!clean || (task.tags || []).includes(clean)) {
      setNewTag('');
      return;
    }
    onUpdateTask({ ...task, tags: [...(task.tags || []), clean] });
    setNewTag('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={task.title}>
      <div onClick={onClose} className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs" />
      <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold">
              {task.key}
            </span>
            {!perms.canEditTasks && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700">
                Read-Only
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {perms.canEditTasks && (
              <button
                onClick={() => onDeleteTask(task.id)}
                aria-label="Delete task"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close drawer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <input
            disabled={!perms.canEditTasks}
            value={task.title}
            onChange={(e) => onUpdateTask({ ...task, title: e.target.value })}
            className="w-full text-xl font-bold bg-transparent outline-none disabled:opacity-80"
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200/60 dark:border-slate-800 text-xs">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Status</label>
              <select
                disabled={!perms.canEditTasks}
                value={task.columnId}
                onChange={(e) => onUpdateTask({ ...task, columnId: e.target.value })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              >
                {project.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Priority</label>
              <select
                disabled={!perms.canEditTasks}
                value={task.priority}
                onChange={(e) => onUpdateTask({ ...task, priority: e.target.value as PriorityId })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              >
                {Object.entries(PRIORITY_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Assignee</label>
              <select
                disabled={!perms.canEditTasks}
                value={task.assigneeId}
                onChange={(e) => onUpdateTask({ ...task, assigneeId: e.target.value })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Start Date</label>
              <input
                disabled={!perms.canEditTasks}
                type="date"
                value={task.startDate || ''}
                onChange={(e) => onUpdateTask({ ...task, startDate: e.target.value })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Due Date</label>
              <input
                disabled={!perms.canEditTasks}
                type="date"
                value={task.dueDate || ''}
                onChange={(e) => onUpdateTask({ ...task, dueDate: e.target.value })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Story Points</label>
              <input
                disabled={!perms.canEditTasks}
                type="number"
                min={0}
                value={task.storyPoints || 0}
                onChange={(e) => onUpdateTask({ ...task, storyPoints: parseInt(e.target.value, 10) || 0 })}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200/60 dark:border-indigo-500/20 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> Time Tracking
              </p>
              <p className="text-[11px] text-indigo-600 dark:text-indigo-300">
                Total logged: <strong>{totalLogged.toFixed(2)}h</strong>
              </p>
            </div>
            {perms.canLogTime && (
              <div className="flex items-center gap-2">
                {isTrackingThis ? (
                  <button
                    onClick={onStopTimer}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Square className="w-3 h-3 fill-current" /> Stop
                  </button>
                ) : (
                  <button
                    onClick={() => onStartTimer(task)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1"
                  >
                    <Play className="w-3 h-3 fill-current" /> Start Timer
                  </button>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const h = parseFloat(manualHours);
                    if (!h || h <= 0) return;
                    onUpdateTask({
                      ...task,
                      timeLogs: [
                        ...(task.timeLogs || []),
                        { id: `tl-${Date.now()}`, userId: currentUser.id, hours: h, date: relDate(0), note: 'Manual entry' },
                      ],
                    });
                    setManualHours('');
                    addToast(`Logged ${h}h`, 'success');
                  }}
                  className="flex gap-1"
                >
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    placeholder="+hrs"
                    value={manualHours}
                    onChange={(e) => setManualHours(e.target.value)}
                    className="w-16 px-2 py-1 text-xs rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-slate-700 outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                  >
                    Log
                  </button>
                </form>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold flex items-center gap-1.5 mb-2">
                <Tag className="w-3.5 h-3.5 text-slate-400" /> Tags
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(task.tags || []).map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium"
                  >
                    {tag}
                    {perms.canEditTasks && (
                      <button
                        type="button"
                        onClick={() => onUpdateTask({ ...task, tags: task.tags.filter((x) => x !== tag) })}
                        className="text-slate-400 hover:text-rose-500"
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {perms.canEditTasks && (
                <form onSubmit={addTag} className="flex gap-1.5">
                  <input
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag..."
                    className="flex-1 px-2.5 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                  >
                    Add
                  </button>
                </form>
              )}
            </div>

            <div>
              <label className="text-xs font-bold flex items-center gap-1.5 mb-2">
                <Link2 className="w-3.5 h-3.5 text-rose-500" /> Blocked By
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(task.blockedBy || []).length === 0 ? (
                  <span className="text-[11px] text-slate-400">No blockers</span>
                ) : (
                  task.blockedBy.map((key) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 text-[11px] font-mono font-semibold"
                    >
                      {key}
                      {perms.canEditTasks && (
                        <button type="button" onClick={() => toggleDependency(key)} className="hover:text-rose-800">
                          ×
                        </button>
                      )}
                    </span>
                  ))
                )}
              </div>
              {perms.canEditTasks && otherTasks.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) toggleDependency(e.target.value);
                  }}
                  className="w-full px-2.5 py-1 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
                >
                  <option value="">+ Toggle blocking task...</option>
                  {otherTasks.map((t) => (
                    <option key={t.id} value={t.key}>
                      {(task.blockedBy || []).includes(t.key) ? '✓ ' : ''}
                      {t.key} — {t.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div>
            <label className="text-xs font-bold block mb-1.5">Description</label>
            <textarea
              disabled={!perms.canEditTasks}
              rows={3}
              value={task.description || ''}
              onChange={(e) => onUpdateTask({ ...task, description: e.target.value })}
              className="w-full text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3 outline-none"
            />
          </div>

          <div>
            <label className="text-xs font-bold block mb-2">
              Subtasks ({(task.subtasks || []).filter((s) => s.done).length}/{(task.subtasks || []).length})
            </label>
            <div className="space-y-1.5 mb-2">
              {(task.subtasks || []).map((s) => (
                <label key={s.id} className="flex items-center gap-2.5 text-sm cursor-pointer">
                  <input
                    disabled={!perms.canEditTasks}
                    type="checkbox"
                    checked={s.done}
                    onChange={() =>
                      onUpdateTask({
                        ...task,
                        subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)),
                      })
                    }
                    className="w-4 h-4 rounded text-indigo-600"
                  />
                  <span className={s.done ? 'line-through text-slate-400' : ''}>{s.text}</span>
                </label>
              ))}
            </div>
            {perms.canEditTasks && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newSub.trim()) return;
                  onUpdateTask({
                    ...task,
                    subtasks: [...(task.subtasks || []), { id: `s-${Date.now()}`, text: newSub.trim(), done: false }],
                  });
                  setNewSub('');
                }}
                className="flex gap-2"
              >
                <input
                  value={newSub}
                  onChange={(e) => setNewSub(e.target.value)}
                  placeholder="Add subtask..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            )}
          </div>

          <div>
            <label className="text-xs font-bold block mb-2">Comments ({(task.comments || []).length})</label>
            <div className="space-y-2.5 mb-3">
              {(task.comments || []).map((c) => {
                const author = users.find((u) => u.id === c.authorId) || users[0];
                return (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">{author.name}</span>
                      <span className="text-slate-400">{c.createdAt}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{c.text}</p>
                  </div>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newComment.trim()) return;
                onUpdateTask({
                  ...task,
                  comments: [
                    ...(task.comments || []),
                    { id: `c-${Date.now()}`, authorId: currentUser.id, text: newComment.trim(), createdAt: 'Just now' },
                  ],
                });
                setNewComment('');
              }}
              className="flex gap-2"
            >
              <input
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="Write a comment..."
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
              />
              <button type="submit" className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
                Post
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
