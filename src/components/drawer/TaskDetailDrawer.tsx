import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  FileUp,
  MessageSquare,
  Paperclip,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useTimer } from '../../context/TimerContext';
import type { Permissions, PriorityId, Project, Task, User } from '../../types';
import { formatRelativeTime, formatTimer } from '../../utils/dates';
import { hasDependencyCycle } from '../../utils/scheduling';

interface TaskDetailDrawerProps {
  project: Project;
  task: Task | undefined;
  users: User[];
  currentUser: User;
  perms: Permissions;
  onClose: () => void;
  onUpdateTask: (taskId: string, patch: Partial<Task>) => Promise<void>;
  onDeleteTask: (taskId: string) => void;
  onAddComment: (taskId: string, text: string) => Promise<void>;
  onLogManualTime: (taskId: string, hours: number, note: string, billable: boolean) => Promise<void>;
  onUploadAttachment: (taskId: string, file: File) => Promise<void>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

function DrawerTimerControls({
  projectId,
  task,
  canLogTime,
}: {
  projectId: string;
  task: Task;
  canLogTime: boolean;
}) {
  const { activeTimer, startTimer, stopTimer } = useTimer();
  const isTrackingThis = activeTimer?.taskId === task.id;

  return (
    <button
      type="button"
      disabled={!canLogTime}
      onClick={() => (isTrackingThis ? void stopTimer() : startTimer(projectId, task))}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-50 ${
        isTrackingThis ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
      }`}
    >
      {isTrackingThis ? (
        <>
          <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> Stop ({formatTimer(activeTimer.elapsedSec)})
        </>
      ) : (
        <>
          <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> Start Timer
        </>
      )}
    </button>
  );
}

export function TaskDetailDrawer({
  project,
  task,
  users,
  perms,
  onClose,
  onUpdateTask,
  onDeleteTask,
  onAddComment,
  onLogManualTime,
  onUploadAttachment,
  addToast,
}: TaskDetailDrawerProps) {
  const [titleDraft, setTitleDraft] = useState(task?.title || '');
  const [descDraft, setDescDraft] = useState(task?.description || '');
  const [newSub, setNewSub] = useState('');
  const [newComment, setNewComment] = useState('');
  const [manualHours, setManualHours] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualBillable, setManualBillable] = useState(true);
  const [newTag, setNewTag] = useState('');
  const [uploading, setUploading] = useState(false);

  const drawerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ids = {
    title: useId(),
    status: useId(),
    priority: useId(),
    assignee: useId(),
    start: useId(),
    due: useId(),
    points: useId(),
    sprint: useId(),
    epic: useId(),
    desc: useId(),
    comment: useId(),
  };

  useEffect(() => {
    if (!task) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [task, onClose]);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const assignableUsers = useMemo(() => users.filter((u) => u.role !== 'viewer'), [users]);

  if (!task) return null;

  const totalLogged = (task.timeLogs || []).reduce((s, l) => s + l.hours, 0);
  const otherTasks = project.tasks.filter((t) => t.id !== task.id);

  const commitTitle = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(task.title);
      addToast('Task title cannot be empty', 'error');
      return;
    }
    if (trimmed !== task.title) {
      void onUpdateTask(task.id, { title: trimmed });
    }
  };

  const commitDesc = () => {
    if (descDraft !== task.description) {
      void onUpdateTask(task.id, { description: descDraft });
    }
  };

  const toggleBlocker = (key: string) => {
    if (!perms.canEditTasks) return;
    const exists = (task.blockedBy || []).includes(key);
    if (!exists && hasDependencyCycle(project.tasks, task.key, key)) {
      addToast(`Cannot add ${key}: would create a circular dependency`, 'error');
      return;
    }
    const next = exists ? task.blockedBy.filter((k) => k !== key) : [...(task.blockedBy || []), key];
    void onUpdateTask(task.id, { blockedBy: next });
  };

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canEditTasks) return;
    const clean = newTag.trim();
    if (!clean) return;
    if (!task.tags.includes(clean)) {
      void onUpdateTask(task.id, { tags: [...task.tags, clean] });
    }
    setNewTag('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadAttachment(task.id, file);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs" onClick={onClose} aria-hidden="true" />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Task ${task.key} Details`}
        className="relative w-full max-w-2xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
              {task.key}
            </span>
            <span className="text-[11px] uppercase font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
              {task.issueType}
            </span>
            <span className="text-xs text-slate-400">{project.name}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {perms.canDeleteTask && (
              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                aria-label={`Delete task ${task.key}`}
                title="Delete Task"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close task drawer"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          <div>
            <label htmlFor={ids.title} className="sr-only">Task Title</label>
            <input
              id={ids.title}
              disabled={!perms.canEditTasks}
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              className="w-full text-lg font-bold bg-transparent border-b border-transparent focus:border-indigo-500 focus:outline-none pb-1 disabled:opacity-80"
            />
          </div>

          {/* Metadata Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label htmlFor={ids.status} className="block text-[11px] text-slate-400 font-semibold mb-1">Status</label>
              <select
                id={ids.status}
                disabled={!perms.canEditTasks}
                value={task.columnId}
                onChange={(e) => void onUpdateTask(task.id, { columnId: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {project.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor={ids.priority} className="block text-[11px] text-slate-400 font-semibold mb-1">Priority</label>
              <select
                id={ids.priority}
                disabled={!perms.canEditTasks}
                value={task.priority}
                onChange={(e) => void onUpdateTask(task.id, { priority: e.target.value as PriorityId })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>

            <div>
              <label htmlFor={ids.assignee} className="block text-[11px] text-slate-400 font-semibold mb-1">Assignee</label>
              <select
                id={ids.assignee}
                disabled={!perms.canEditTasks}
                value={task.assigneeId}
                onChange={(e) => void onUpdateTask(task.id, { assigneeId: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {assignableUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor={ids.start} className="block text-[11px] text-slate-400 font-semibold mb-1">Start Date</label>
              <input
                id={ids.start}
                type="date"
                disabled={!perms.canEditTasks}
                value={task.startDate || ''}
                onChange={(e) => void onUpdateTask(task.id, { startDate: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor={ids.due} className="block text-[11px] text-slate-400 font-semibold mb-1">Due Date</label>
              <input
                id={ids.due}
                type="date"
                disabled={!perms.canEditTasks}
                value={task.dueDate || ''}
                onChange={(e) => void onUpdateTask(task.id, { dueDate: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor={ids.points} className="block text-[11px] text-slate-400 font-semibold mb-1">Story Points</label>
              <input
                id={ids.points}
                type="number"
                min={0}
                max={100}
                disabled={!perms.canEditTasks}
                value={task.storyPoints}
                onChange={(e) =>
                  void onUpdateTask(task.id, { storyPoints: Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0)) })
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div>
              <label htmlFor={ids.sprint} className="block text-[11px] text-slate-400 font-semibold mb-1">Sprint</label>
              <select
                id={ids.sprint}
                disabled={!perms.canEditTasks}
                value={task.sprintId || ''}
                onChange={(e) => void onUpdateTask(task.id, { sprintId: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Backlog</option>
                {project.sprints.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            <div>
              <label htmlFor={ids.epic} className="block text-[11px] text-slate-400 font-semibold mb-1">Epic</label>
              <select
                id={ids.epic}
                disabled={!perms.canEditTasks}
                value={task.epicId || ''}
                onChange={(e) => void onUpdateTask(task.id, { epicId: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">No Epic</option>
                {project.epics.map((ep) => <option key={ep.id} value={ep.id}>{ep.name}</option>)}
              </select>
            </div>
          </div>

          {/* Time Tracking */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-indigo-500" aria-hidden="true" />
                  Time Tracking
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Total logged: <strong className="text-slate-800 dark:text-slate-200">{totalLogged.toFixed(2)}h</strong>
                </div>
              </div>
              <DrawerTimerControls projectId={project.id} task={task} canLogTime={perms.canLogTime} />
            </div>

            {perms.canLogTime && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const hrs = parseFloat(manualHours);
                  if (!Number.isFinite(hrs) || hrs < 0.1 || hrs > 24) {
                    addToast('Hours must be between 0.1 and 24', 'error');
                    return;
                  }
                  void onLogManualTime(task.id, hrs, manualNote.trim() || 'Manual entry', manualBillable);
                  setManualHours('');
                  setManualNote('');
                }}
                className="flex flex-wrap gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700"
              >
                <input
                  type="number"
                  step="0.25"
                  min="0.1"
                  max="24"
                  aria-label="Manual hours"
                  value={manualHours}
                  onChange={(e) => setManualHours(e.target.value)}
                  placeholder="Hours (e.g. 2.5)"
                  className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <input
                  aria-label="Time entry note"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Work description..."
                  className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={manualBillable}
                    onChange={(e) => setManualBillable(e.target.checked)}
                    className="rounded accent-indigo-600"
                  />
                  Billable
                </label>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
                >
                  Log Time
                </button>
              </form>
            )}
          </div>

          {/* Tags & Dependencies */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="block text-xs font-bold mb-1.5">Tags</span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {task.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    {tag}
                    {perms.canEditTasks && (
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() => void onUpdateTask(task.id, { tags: task.tags.filter((x) => x !== tag) })}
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
                    aria-label="Add tag"
                    value={newTag}
                    onChange={(e) => setNewTag(e.target.value)}
                    placeholder="Add tag..."
                    className="flex-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                  <button type="submit" aria-label="Add tag button" className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-semibold">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </div>

            <div>
              <span className="block text-xs font-bold mb-1.5 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                Blocked By (Cycle-Safe)
              </span>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(task.blockedBy || []).length === 0 ? (
                  <span className="text-[11px] text-slate-400">No blocking dependencies</span>
                ) : (
                  task.blockedBy.map((key) => (
                    <span
                      key={key}
                      className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30"
                    >
                      {key}
                      {perms.canEditTasks && (
                        <button type="button" aria-label={`Remove blocker ${key}`} onClick={() => toggleBlocker(key)}>
                          ×
                        </button>
                      )}
                    </span>
                  ))
                )}
              </div>
              {perms.canEditTasks && otherTasks.length > 0 && (
                <select
                  aria-label="Add blocking dependency"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) toggleBlocker(e.target.value);
                  }}
                  className="w-full px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value="">+ Add dependency...</option>
                  {otherTasks.map((ot) => (
                    <option key={ot.id} value={ot.key}>
                      {ot.key} — {ot.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Description */}
          <div>
            <label htmlFor={ids.desc} className="block text-xs font-bold mb-1.5">Description</label>
            <textarea
              id={ids.desc}
              disabled={!perms.canEditTasks}
              value={descDraft}
              onChange={(e) => setDescDraft(e.target.value)}
              onBlur={commitDesc}
              rows={3}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs leading-relaxed"
            />
          </div>

          {/* Attachments */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                Attachments ({task.attachments?.length || 0})
              </span>
              {perms.canEditTasks && (
                <>
                  <input ref={fileInputRef} type="file" onChange={handleFileChange} className="hidden" />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <FileUp className="w-3.5 h-3.5" /> {uploading ? 'Uploading...' : 'Upload File'}
                  </button>
                </>
              )}
            </div>
            {(task.attachments || []).length > 0 && (
              <div className="space-y-1.5">
                {task.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={att.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs hover:border-indigo-400"
                  >
                    <span className="font-medium truncate">{att.filename}</span>
                    <span className="text-[11px] text-slate-400 shrink-0 ml-2">
                      {(att.size / 1024).toFixed(1)} KB
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Subtasks */}
          <div>
            <div className="text-xs font-bold mb-2">
              Subtasks ({task.subtasks.filter((s) => s.done).length}/{task.subtasks.length})
            </div>
            <div className="space-y-1.5 mb-2.5">
              {task.subtasks.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/50 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                    <input
                      type="checkbox"
                      checked={s.done}
                      disabled={!perms.canEditTasks}
                      onChange={() =>
                        void onUpdateTask(task.id, {
                          subtasks: task.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)),
                        })
                      }
                      className="rounded accent-indigo-600"
                    />
                    <span className={s.done ? 'line-through text-slate-400' : ''}>{s.text}</span>
                  </label>
                  {perms.canEditTasks && (
                    <button
                      type="button"
                      aria-label={`Remove subtask ${s.text}`}
                      onClick={() =>
                        void onUpdateTask(task.id, {
                          subtasks: task.subtasks.filter((x) => x.id !== s.id),
                        })
                      }
                      className="text-slate-400 hover:text-rose-500 px-1"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
            {perms.canEditTasks && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newSub.trim()) return;
                  void onUpdateTask(task.id, {
                    subtasks: [...task.subtasks, { id: `sub-${Date.now()}`, text: newSub.trim(), done: false }],
                  });
                  setNewSub('');
                }}
                className="flex gap-2"
              >
                <input
                  aria-label="New subtask"
                  value={newSub}
                  onChange={(e) => setNewSub(e.target.value)}
                  placeholder="Add subtask..."
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold">
                  Add
                </button>
              </form>
            )}
          </div>

          {/* Comments (@mentions supported) */}
          <div>
            <div className="text-xs font-bold flex items-center gap-1.5 mb-2.5">
              <MessageSquare className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
              Comments ({task.comments.length})
            </div>
            <div className="space-y-2.5 mb-3">
              {task.comments.map((c) => {
                const author = userMap.get(c.authorId);
                return (
                  <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 text-xs">
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold">{author?.name || 'Deleted User'}</span>
                      <span className="text-[11px] text-slate-400" title={c.createdAt}>
                        {formatRelativeTime(c.createdAt)}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{c.text}</p>
                  </div>
                );
              })}
            </div>
            {perms.canComment && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newComment.trim()) return;
                  void onAddComment(task.id, newComment.trim());
                  setNewComment('');
                }}
                className="flex gap-2"
              >
                <label htmlFor={ids.comment} className="sr-only">Write a comment</label>
                <input
                  id={ids.comment}
                  value={newComment}
                  onChange={(e) => setNewComment(e.target.value)}
                  placeholder="Write a comment... (tip: type @Marcus to mention)"
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
                <button
                  type="submit"
                  aria-label="Send comment"
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
