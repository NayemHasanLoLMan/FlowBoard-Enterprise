import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Copy,
  Eye,
  FileUp,
  Link2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Paperclip,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { useTimer } from '../../context/TimerContext';
import type { IssueLinkType, Permissions, PriorityId, Project, Task, TaskIssueType, User } from '../../types';
import { formatRelativeTime, formatTimer } from '../../utils/dates';
import { hasDependencyCycle } from '../../utils/scheduling';
import { IssueTypeIcon, PriorityIcon, StatusLozenge } from '../common/JiraPrimitives';

interface TaskDetailDrawerProps {
  project: Project;
  task: Task | undefined;
  users: User[];
  currentUser: User;
  perms: Permissions;
  onClose: () => void;
  onUpdateTask: (
    taskId: string,
    patch: Partial<Omit<Task, 'reporterId' | 'sprintId' | 'epicId' | 'fixVersionId'>> & {
      reporterId?: string | null;
      sprintId?: string | null;
      epicId?: string | null;
      fixVersionId?: string | null;
    }
  ) => Promise<void>;
  onDeleteTask: (taskId: string) => void;
  onCloneTask?: (taskId: string) => Promise<void>;
  onOpenTaskByKey?: (taskKey: string) => void;
  onAddComment: (taskId: string, text: string) => Promise<void>;
  onToggleCommentReaction?: (taskId: string, commentId: string, emoji: '👍' | '🎉' | '👀' | '🚀' | '❤️') => Promise<void>;
  onLogManualTime: (taskId: string, hours: number, note: string, billable: boolean) => Promise<void>;
  onUploadAttachment: (taskId: string, file: File) => Promise<void>;
  addToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

const REACTION_EMOJIS = ['👍', '🎉', '👀', '🚀', '❤️'] as const;

function renderSafeCommentLine(line: string, keyPrefix: string): React.ReactNode[] {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|@[A-Za-z0-9_.-]+)/g;
  const parts = line.split(tokenRe);
  return parts.map((part, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={key} className="font-semibold text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={key} className="px-1 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 font-mono text-xs text-indigo-700 dark:text-indigo-300">
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a key={key} href={linkMatch[2]} target="_blank" rel="noopener noreferrer" className="text-indigo-600 dark:text-indigo-400 underline">
          {linkMatch[1]}
        </a>
      );
    }
    if (part.startsWith('@') && part.length > 1) {
      return <span key={key} className="font-semibold text-indigo-600 dark:text-indigo-400">{part}</span>;
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

const LINK_LABELS: Record<IssueLinkType, string> = {
  blocks: 'blocks',
  is_blocked_by: 'is blocked by',
  relates_to: 'relates to',
  duplicates: 'duplicates',
};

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
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white disabled:opacity-50 ${
        isTrackingThis ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'
      }`}
    >
      {isTrackingThis ? (
        <>
          <Square className="w-3 h-3 fill-current" aria-hidden="true" /> Stop ({formatTimer(activeTimer.elapsedSec)})
        </>
      ) : (
        <>
          <Play className="w-3 h-3 fill-current" aria-hidden="true" /> Start Timer
        </>
      )}
    </button>
  );
}

export function TaskDetailDrawer({
  project,
  task,
  users,
  currentUser,
  perms,
  onClose,
  onUpdateTask,
  onDeleteTask,
  onCloneTask,
  onOpenTaskByKey,
  onAddComment,
  onToggleCommentReaction,
  onLogManualTime,
  onUploadAttachment,
  addToast,
}: TaskDetailDrawerProps) {
  const [titleDraft, setTitleDraft] = useState(task?.title || '');
  const [descDraft, setDescDraft] = useState(task?.description || '');
  const [pointsDraft, setPointsDraft] = useState(String(task?.storyPoints ?? 0));
  const [lastSyncedPoints, setLastSyncedPoints] = useState(task?.storyPoints ?? 0);
  if ((task?.storyPoints ?? 0) !== lastSyncedPoints) {
    setLastSyncedPoints(task?.storyPoints ?? 0);
    setPointsDraft(String(task?.storyPoints ?? 0));
  }
  const [newSub, setNewSub] = useState('');
  const [newComment, setNewComment] = useState('');
  const [manualHours, setManualHours] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualBillable, setManualBillable] = useState(true);
  const [newTag, setNewTag] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activityTab, setActivityTab] = useState<'all' | 'comments' | 'history' | 'worklog'>('comments');
  const [newLinkType, setNewLinkType] = useState<IssueLinkType>('relates_to');
  const [newLinkKey, setNewLinkKey] = useState('');
  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldVal, setNewFieldVal] = useState('');

  const drawerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const ids = {
    title: useId(),
    status: useId(),
    issueType: useId(),
    priority: useId(),
    assignee: useId(),
    reporter: useId(),
    start: useId(),
    due: useId(),
    points: useId(),
    sprint: useId(),
    epic: useId(),
    release: useId(),
    desc: useId(),
    comment: useId(),
  };

  const hasTask = Boolean(task);
  useEffect(() => {
    if (!hasTask) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prevFocus?.focus?.();
    };
  }, [hasTask]);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const assignableUsers = useMemo(() => users.filter((u) => u.role !== 'viewer'), [users]);

  if (!task) return null;

  const currentCol = project.columns.find((c) => c.id === task.columnId);
  const currentEpic = task.epicId ? project.epics.find((e) => e.id === task.epicId) : undefined;
  const totalLogged = (task.timeLogs || []).reduce((s, l) => (l.status === 'rejected' ? s : s + l.hours), 0);
  const otherTasks = project.tasks.filter((t) => t.id !== task.id);
  const doneSubs = task.subtasks.filter((s) => s.done).length;
  const subPct = task.subtasks.length ? Math.round((doneSubs / task.subtasks.length) * 100) : 0;
  const isWatching = (task.watchers || []).includes(currentUser.id);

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

  const handleAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.canEditTasks || !newLinkKey) return;
    const existing = task.linkedIssues || [];
    if (existing.some((l) => l.type === newLinkType && l.taskKey === newLinkKey)) return;
    void onUpdateTask(task.id, { linkedIssues: [...existing, { type: newLinkType, taskKey: newLinkKey }] });
    setNewLinkKey('');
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

  const copyIssueLink = async () => {
    try {
      const url = `${window.location.origin}/projects/${encodeURIComponent(project.id)}/tasks/${encodeURIComponent(task.id)}`;
      await navigator.clipboard.writeText(url);
      addToast(`Copied link to ${task.key}`, 'success');
    } catch {
      addToast('Clipboard unavailable in this browser context', 'error');
    }
  };

  const toggleWatch = () => {
    if (!perms.canEditTasks) return;
    const next = isWatching
      ? (task.watchers || []).filter((id) => id !== currentUser.id)
      : [...(task.watchers || []), currentUser.id];
    void onUpdateTask(task.id, { watchers: next });
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex ${
        expanded ? 'items-end sm:items-center justify-center p-0 sm:p-5' : 'justify-end'
      }`}
    >
      <div
        className="fb-modal-backdrop absolute inset-0 bg-slate-950/65 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Issue ${task.key} Details`}
        className={
          expanded
            ? 'fb-modal-enter fb-glass relative w-full max-w-5xl h-[92vh] rounded-t-2xl sm:rounded-2xl shadow-[0_32px_90px_rgba(0,0,0,0.65)] border border-slate-200/80 dark:border-white/12 flex flex-col overflow-hidden'
            : 'fb-slide-over fb-glass relative w-full max-w-4xl h-full border-l border-slate-200/80 dark:border-white/12 shadow-[0_32px_90px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden'
        }
      >
        {/* Breadcrumb Header */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <span className="text-slate-400 truncate hidden sm:inline">{project.name}</span>
            <span className="text-slate-300 dark:text-slate-600 hidden sm:inline">/</span>
            {currentEpic && (
              <>
                <span
                  className="text-xs font-bold uppercase px-1.5 py-0.5 rounded-md text-white truncate max-w-[140px]"
                  style={{ backgroundColor: currentEpic.color }}
                >
                  {currentEpic.name}
                </span>
                <span className="text-slate-300 dark:text-slate-600">/</span>
              </>
            )}
            <IssueTypeIcon type={task.issueType} className="w-3.5 h-3.5" />
            <span className="font-mono font-bold text-slate-900 dark:text-slate-300">{task.key}</span>
          </div>

          <div className="flex items-center gap-1">
            {perms.canEditTasks && (
              <button
                type="button"
                onClick={toggleWatch}
                title={isWatching ? 'Stop watching' : 'Watch issue'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium border ${
                  isWatching
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/40'
                    : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500'
                }`}
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{task.watchers?.length || 0}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void copyIssueLink()}
              title="Copy issue link"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Copy Link</span>
            </button>
            {perms.canEditTasks && onCloneTask && (
              <button
                type="button"
                onClick={() => void onCloneTask(task.id)}
                title="Clone issue"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Clone</span>
              </button>
            )}
            {perms.canDeleteTask && (
              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                aria-label={`Delete task ${task.key}`}
                title="Delete Issue"
                className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? 'Dock inspector to right' : 'Expand inspector to center view'}
              title={expanded ? 'Dock right' : 'Expand view'}
              className="hidden sm:inline-flex p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close issue dialog"
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Two-Column Jira Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT COLUMN (Primary Content: Title, Description, Subtasks, Links, Attachments, Tabbed Activity) */}
          <div className="lg:col-span-8 p-5 sm:p-6 space-y-6 lg:border-r border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor={ids.title} className="sr-only">Task Title</label>
              <input
                id={ids.title}
                disabled={!perms.canEditTasks}
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                className="w-full text-xl font-semibold text-slate-900 dark:text-slate-100 bg-transparent border-b border-transparent focus:border-indigo-600 focus:outline-none pb-1 disabled:opacity-80"
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor={ids.desc} className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Description
              </label>
              <textarea
                id={ids.desc}
                disabled={!perms.canEditTasks}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onBlur={commitDesc}
                rows={4}
                placeholder="Add a description, acceptance notes, or steps to reproduce..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs leading-relaxed focus:bg-white dark:focus:bg-slate-900"
              />
            </div>

            {/* Subtasks with Progress Bar */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Child Issues / Subtasks ({doneSubs}/{task.subtasks.length})
                </span>
                {task.subtasks.length > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">{subPct}% Done</span>
                )}
              </div>
              {task.subtasks.length > 0 && (
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mb-3">
                  <div className="h-full rounded-full bg-emerald-600 fb-progress-fill" style={{ width: `${subPct}%` }} />
                </div>
              )}
              <div className="space-y-1 mb-2.5">
                {task.subtasks.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-950 text-xs transition-colors"
                  >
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
                    placeholder="Add child subtask..."
                    className="flex-1 px-2.5 py-1.5 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold">
                    Add
                  </button>
                </form>
              )}
            </div>

            {/* Linked Issues + Cycle-Safe Blockers */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                Linked Issues &amp; Blockers
              </div>

              {(task.blockedBy || []).length > 0 && (
                <div className="space-y-1">
                  <div className="text-xs font-bold uppercase text-rose-600 dark:text-rose-400 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" /> Blocked By (Cycle-Safe)
                  </div>
                  {task.blockedBy.map((key) => {
                    const target = project.tasks.find((t) => t.key === key);
                    return (
                      <div
                        key={`blk-${key}`}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTaskByKey?.(key)}
                          className="flex items-center gap-2 text-left hover:underline min-w-0"
                        >
                          <span className="font-mono font-bold text-rose-700 dark:text-rose-300">{key}</span>
                          <span className="truncate">{target?.title || 'Linked task'}</span>
                        </button>
                        {perms.canEditTasks && (
                          <button type="button" aria-label={`Remove blocker ${key}`} onClick={() => toggleBlocker(key)} className="text-rose-500 px-1">
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {(task.linkedIssues || []).length > 0 && (
                <div className="space-y-1">
                  {(task.linkedIssues || []).map((lnk, idx) => {
                    const target = project.tasks.find((t) => t.key === lnk.taskKey);
                    return (
                      <div
                        key={`${lnk.type}-${lnk.taskKey}-${idx}`}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-slate-100/80 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenTaskByKey?.(lnk.taskKey)}
                          className="flex items-center gap-2 text-left hover:underline min-w-0"
                        >
                          <span className="text-xs font-semibold uppercase px-1.5 py-0.2 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            {LINK_LABELS[lnk.type]}
                          </span>
                          <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{lnk.taskKey}</span>
                          <span className="truncate">{target?.title || ''}</span>
                        </button>
                        {perms.canEditTasks && (
                          <button
                            type="button"
                            aria-label={`Remove link ${lnk.taskKey}`}
                            onClick={() =>
                              void onUpdateTask(task.id, {
                                linkedIssues: (task.linkedIssues || []).filter((_, i) => i !== idx),
                              })
                            }
                            className="text-slate-400 hover:text-rose-500 px-1"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {perms.canEditTasks && otherTasks.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <form onSubmit={handleAddLink} className="flex gap-1.5 text-xs">
                    <select
                      aria-label="Issue link type"
                      value={newLinkType}
                      onChange={(e) => setNewLinkType(e.target.value as IssueLinkType)}
                      className="px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950"
                    >
                      <option value="relates_to">relates to</option>
                      <option value="blocks">blocks</option>
                      <option value="is_blocked_by">is blocked by</option>
                      <option value="duplicates">duplicates</option>
                    </select>
                    <select
                      aria-label="Select issue to link"
                      value={newLinkKey}
                      onChange={(e) => setNewLinkKey(e.target.value)}
                      className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950"
                    >
                      <option value="">Link issue...</option>
                      {otherTasks.map((ot) => (
                        <option key={ot.id} value={ot.key}>{ot.key} — {ot.title}</option>
                      ))}
                    </select>
                    <button type="submit" disabled={!newLinkKey} className="px-2.5 py-1 rounded-md bg-slate-200 dark:bg-slate-700 font-semibold disabled:opacity-40">
                      Link
                    </button>
                  </form>
                  <select
                    aria-label="Add blocking dependency"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) toggleBlocker(e.target.value);
                    }}
                    className="px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs"
                  >
                    <option value="">+ Add hard blocker (cycle-checked)...</option>
                    {otherTasks.map((ot) => (
                      <option key={ot.id} value={ot.key}>{ot.key} — {ot.title}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Attachments */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Paperclip className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                  Attachments ({task.attachments?.length || 0})
                </span>
                {perms.canEditTasks && (
                  <>
                    <input ref={fileInputRef} type="file" onChange={handleFileChange} className="hidden" />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <FileUp className="w-3.5 h-3.5" /> {uploading ? 'Uploading...' : 'Attach'}
                    </button>
                  </>
                )}
              </div>
              {(task.attachments || []).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {task.attachments.map((att) => (
                    <a
                      key={att.id}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between p-2 rounded-md bg-slate-100/80 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs hover:border-indigo-600"
                    >
                      <span className="font-medium truncate">{att.filename}</span>
                      <span className="text-xs text-slate-400 shrink-0 ml-2">
                        {(att.size / 1024).toFixed(1)} KB
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Jira Tabbed Activity Section (All | Comments | History | Work log) */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-bold">Activity</span>
                <div className="inline-flex items-center gap-1 text-xs">
                  <span className="text-xs text-slate-400 mr-1">Show:</span>
                  {(
                    [
                      ['all', 'All'],
                      ['comments', `Comments (${task.comments.length})`],
                      ['history', `History (${task.activity?.length || 0})`],
                      ['worklog', `Work log (${task.timeLogs?.length || 0})`],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActivityTab(id)}
                      className={`px-2 py-1 rounded-md text-xs font-semibold transition-colors ${
                        activityTab === id
                          ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {(activityTab === 'comments' || activityTab === 'all') && (
                <div className="space-y-2.5">
                  {perms.canComment && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newComment.trim()) return;
                        void onAddComment(task.id, newComment.trim());
                        setNewComment('');
                      }}
                      className="space-y-1.5"
                    >
                      <div className="flex items-center gap-1 text-xs text-slate-400">
                        <button
                          type="button"
                          onClick={() => setNewComment((v) => `${v}${v ? ' ' : ''}**bold**`)}
                          className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 font-semibold"
                        >
                          B
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewComment((v) => `${v}${v ? ' ' : ''}\`code\``)}
                          className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800 font-mono"
                        >
                          {'</>'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewComment((v) => `${v}${v ? '\n' : ''}- `)}
                          className="px-1.5 py-0.5 rounded hover:bg-slate-200/70 dark:hover:bg-slate-800"
                        >
                          • List
                        </button>
                        <span className="ml-auto text-xs">Markdown &amp; @mentions supported</span>
                      </div>
                      <div className="relative flex gap-2 items-end">
                        <label htmlFor={ids.comment} className="sr-only">Write a comment</label>
                        {(() => {
                          const mentionMatch = /(?:^|\s)@([a-zA-Z0-9._-]{0,24})$/.exec(newComment);
                          const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
                          const mentionCandidates =
                            mentionQuery !== null
                              ? users
                                  .filter(
                                    (u) =>
                                      u.status !== 'disabled' &&
                                      (u.name.toLowerCase().includes(mentionQuery) || u.email.toLowerCase().includes(mentionQuery))
                                  )
                                  .slice(0, 5)
                              : [];
                          const insertMention = (u: User) => {
                            const handle = u.name.split(/\s+/)[0] || u.name;
                            setNewComment((prev) => prev.replace(/@[a-zA-Z0-9._-]{0,24}$/, `@${handle} `));
                          };
                          return (
                            <>
                              {mentionCandidates.length > 0 && (
                                <div
                                  role="listbox"
                                  aria-label="Mention teammate"
                                  className="absolute bottom-full left-0 mb-1.5 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg z-30 overflow-hidden"
                                >
                                  {mentionCandidates.map((u) => (
                                    <button
                                      key={u.id}
                                      type="button"
                                      role="option"
                                      aria-selected={false}
                                      onMouseDown={(ev) => {
                                        ev.preventDefault();
                                        insertMention(u);
                                      }}
                                      className="w-full px-3 py-2 flex items-center gap-2 text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-500/15 transition-colors"
                                    >
                                      <span className={`w-5 h-5 rounded-full ${u.color} text-white text-xs font-bold flex items-center justify-center shrink-0`}>
                                        {u.initials}
                                      </span>
                                      <span className="font-medium text-slate-900 dark:text-slate-100 truncate">{u.name}</span>
                                      <span className="text-slate-400 truncate ml-auto">{u.title}</span>
                                    </button>
                                  ))}
                                </div>
                              )}
                              <textarea
                                id={ids.comment}
                                rows={2}
                                value={newComment}
                                onChange={(e) => setNewComment(e.target.value)}
                                onKeyDown={(e) => {
                                  if (mentionCandidates.length > 0 && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
                                    e.preventDefault();
                                    insertMention(mentionCandidates[0]);
                                  }
                                }}
                                placeholder="Add a comment... (**bold**, `code`, [link](https://...), @mention)"
                                className="flex-1 px-3 py-2 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs resize-none"
                              />
                            </>
                          );
                        })()}
                        <button
                          type="submit"
                          aria-label="Send comment"
                          className="px-3 py-2 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1 h-9"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </form>
                  )}
                  {task.comments.map((c) => {
                    const author = userMap.get(c.authorId);
                    const reactions = c.reactions || {};
                    return (
                      <div key={c.id} className="p-3 rounded-md bg-slate-100/80 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-xs space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold flex items-center gap-1.5">
                            <MessageSquare className="w-3 h-3 text-indigo-600" />
                            {author?.name || 'Team Member'}
                          </span>
                          <span className="text-xs text-slate-400" title={c.createdAt}>
                            {formatRelativeTime(c.createdAt)}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-300 space-y-1 whitespace-pre-wrap">
                          {c.text.split('\n').map((line, lineIdx) => (
                            <p key={lineIdx}>{renderSafeCommentLine(line, `${c.id}-${lineIdx}`)}</p>
                          ))}
                        </div>
                        {onToggleCommentReaction && perms.canComment && (
                          <div className="flex flex-wrap items-center gap-1 pt-1">
                            {REACTION_EMOJIS.map((emoji) => {
                              const usersReacted = reactions[emoji] || [];
                              const mine = usersReacted.includes(currentUser.id);
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  aria-label={`React ${emoji}`}
                                  onClick={() => void onToggleCommentReaction(task.id, c.id, emoji)}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-xs transition-colors ${
                                    mine
                                      ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                                      : usersReacted.length > 0
                                      ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                      : 'border-transparent text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 opacity-70 hover:opacity-100'
                                  }`}
                                >
                                  <span>{emoji}</span>
                                  {usersReacted.length > 0 && <span className="font-mono">{usersReacted.length}</span>}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {(activityTab === 'history' || activityTab === 'all') && (
                <div className="space-y-1.5">
                  {(task.activity || []).map((act) => {
                    const actor = userMap.get(act.userId);
                    return (
                      <div key={act.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
                        <span>
                          <strong className="font-semibold">{actor?.name || 'User'}</strong>{' '}
                          <span className="text-slate-500">{act.text}</span>
                        </span>
                        <span className="text-xs text-slate-400">{formatRelativeTime(act.createdAt)}</span>
                      </div>
                    );
                  })}
                </div>
              )}

              {(activityTab === 'worklog' || activityTab === 'all') && (
                <div className="space-y-3">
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
                      className="flex flex-wrap gap-2 p-2.5 rounded-md bg-slate-100/80 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
                    >
                      <input
                        type="number"
                        step="any"
                        min="0.1"
                        max="24"
                        aria-label="Manual hours"
                        value={manualHours}
                        onChange={(e) => setManualHours(e.target.value)}
                        placeholder="Hours (e.g. 2)"
                        className="w-24 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
                      />
                      <input
                        aria-label="Time entry note"
                        value={manualNote}
                        onChange={(e) => setManualNote(e.target.value)}
                        placeholder="Work logged..."
                        className="flex-1 min-w-[120px] px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
                      />
                      <label className="inline-flex items-center gap-1 text-xs text-slate-500">
                        <input
                          type="checkbox"
                          checked={manualBillable}
                          onChange={(e) => setManualBillable(e.target.checked)}
                          className="rounded accent-indigo-600"
                        />
                        Billable
                      </label>
                      <button type="submit" className="px-2.5 py-1 rounded-md bg-indigo-600 text-white text-xs font-semibold">
                        Log Work
                      </button>
                    </form>
                  )}
                  {(task.timeLogs || []).map((tl) => {
                    const who = userMap.get(tl.userId);
                    return (
                      <div key={tl.id} className="flex items-center justify-between text-xs p-2 rounded-md bg-slate-100/80 dark:bg-slate-950">
                        <span>
                          <strong>{who?.name || 'Member'}</strong> logged <strong>{tl.hours}h</strong> — {tl.note}
                        </span>
                        <span className="text-xs font-mono text-slate-400">{tl.date}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN (Jira Details Panel) */}
          <div className="lg:col-span-4 p-5 space-y-4 bg-slate-50 dark:bg-slate-950">
            {/* Prominent Status Selector */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1">
                <label htmlFor={ids.status} className="sr-only">Status</label>
                {perms.canEditTasks ? (
                  <select
                    id={ids.status}
                    value={task.columnId}
                    onChange={(e) => void onUpdateTask(task.id, { columnId: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-md font-bold uppercase text-xs bg-indigo-600 text-white cursor-pointer"
                  >
                    {project.columns.map((c) => <option key={c.id} value={c.id} className="bg-white text-slate-900">{c.name}</option>)}
                  </select>
                ) : (
                  <StatusLozenge category={currentCol?.category || 'todo'} label={currentCol?.name || 'Status'} />
                )}
              </div>
              <DrawerTimerControls projectId={project.id} task={task} canLogTime={perms.canLogTime} />
            </div>

            {/* Pinned Details Card */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-slate-100">Details</div>
              <div className="p-3.5 space-y-3">
                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.assignee} className="col-span-5 text-slate-500 font-medium">Assignee</label>
                  <select
                    id={ids.assignee}
                    disabled={!perms.canEditTasks}
                    value={task.assigneeId}
                    onChange={(e) => void onUpdateTask(task.id, { assigneeId: e.target.value })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    {assignableUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.reporter} className="col-span-5 text-slate-500 font-medium">Reporter</label>
                  <select
                    id={ids.reporter}
                    disabled={!perms.canEditTasks}
                    value={task.reporterId || ''}
                    onChange={(e) => void onUpdateTask(task.id, { reporterId: e.target.value || null })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    <option value="">Unset</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.issueType} className="col-span-5 text-slate-500 font-medium">Issue Type</label>
                  <select
                    id={ids.issueType}
                    disabled={!perms.canEditTasks}
                    value={task.issueType}
                    onChange={(e) => void onUpdateTask(task.id, { issueType: e.target.value as TaskIssueType })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 capitalize"
                  >
                    <option value="task">Task</option>
                    <option value="story">Story</option>
                    <option value="bug">Bug</option>
                    <option value="epic">Epic</option>
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.priority} className="col-span-5 text-slate-500 font-medium flex items-center gap-1">
                    Priority <PriorityIcon priority={task.priority} />
                  </label>
                  <select
                    id={ids.priority}
                    disabled={!perms.canEditTasks}
                    value={task.priority}
                    onChange={(e) => void onUpdateTask(task.id, { priority: e.target.value as PriorityId })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    <option value="urgent">Urgent</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.sprint} className="col-span-5 text-slate-500 font-medium">Sprint</label>
                  <select
                    id={ids.sprint}
                    disabled={!perms.canEditTasks}
                    value={task.sprintId || ''}
                    onChange={(e) => void onUpdateTask(task.id, { sprintId: e.target.value || null })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    <option value="">Backlog</option>
                    {project.sprints.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.epic} className="col-span-5 text-slate-500 font-medium">Parent Epic</label>
                  <select
                    id={ids.epic}
                    disabled={!perms.canEditTasks}
                    value={task.epicId || ''}
                    onChange={(e) => void onUpdateTask(task.id, { epicId: e.target.value || null })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    <option value="">None</option>
                    {project.epics.map((ep) => <option key={ep.id} value={ep.id}>{ep.name}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.release} className="col-span-5 text-slate-500 font-medium">Fix Version</label>
                  <select
                    id={ids.release}
                    disabled={!perms.canEditTasks}
                    value={task.fixVersionId || ''}
                    onChange={(e) => void onUpdateTask(task.id, { fixVersionId: e.target.value || null })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  >
                    <option value="">None</option>
                    {(project.releases || []).map((rel) => <option key={rel.id} value={rel.id}>{rel.name}</option>)}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.points} className="col-span-5 text-slate-500 font-medium">Story Points</label>
                  <input
                    id={ids.points}
                    type="number"
                    min={0}
                    max={100}
                    disabled={!perms.canEditTasks}
                    value={pointsDraft}
                    onChange={(e) => setPointsDraft(e.target.value)}
                    onBlur={() => {
                      const next = Math.max(0, Math.min(100, parseInt(pointsDraft, 10) || 0));
                      setPointsDraft(String(next));
                      if (next !== task.storyPoints) {
                        void onUpdateTask(task.id, { storyPoints: next });
                      }
                    }}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 font-mono"
                  />
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.start} className="col-span-5 text-slate-500 font-medium">Start Date</label>
                  <input
                    id={ids.start}
                    type="date"
                    disabled={!perms.canEditTasks}
                    value={task.startDate || ''}
                    onChange={(e) => void onUpdateTask(task.id, { startDate: e.target.value })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  />
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label htmlFor={ids.due} className="col-span-5 text-slate-500 font-medium">Due Date</label>
                  <input
                    id={ids.due}
                    type="date"
                    disabled={!perms.canEditTasks}
                    value={task.dueDate || ''}
                    onChange={(e) => void onUpdateTask(task.id, { dueDate: e.target.value })}
                    className="col-span-7 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                  />
                </div>

                {/* Time Tracking Summary */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-indigo-600" /> Time Logged
                    </span>
                    <span className="font-mono font-bold">{totalLogged.toFixed(2)}h</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600"
                      style={{
                        width: `${Math.min(100, Math.round((totalLogged / Math.max(1, task.estimateHours || task.storyPoints * 2 || 8)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Labels */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
                  <span className="text-slate-500 font-medium block">Labels</span>
                  <div className="flex flex-wrap gap-1">
                    {task.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300"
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
                    <form onSubmit={addTag} className="flex gap-1">
                      <input
                        aria-label="Add label"
                        value={newTag}
                        onChange={(e) => setNewTag(e.target.value)}
                        placeholder="Add label..."
                        className="flex-1 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                      />
                      <button type="submit" aria-label="Add tag button" className="px-2 py-1 rounded-md bg-slate-200 dark:bg-slate-700 font-semibold">
                        <Plus className="w-3 h-3" />
                      </button>
                    </form>
                  )}
                </div>

                {/* Custom Fields */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                  <span className="text-slate-500 font-medium block">Custom Fields</span>
                  {Object.entries(task.customFields || {}).length > 0 && (
                    <div className="space-y-1">
                      {Object.entries(task.customFields || {}).map(([k, v]) => (
                        <div
                          key={k}
                          className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-slate-100/80 dark:bg-slate-950 border border-slate-200/60 dark:border-slate-800"
                        >
                          <span className="text-slate-500 truncate">{k}:</span>
                          <span className="font-medium text-slate-800 dark:text-slate-200 truncate flex-1 text-right">{v}</span>
                          {perms.canEditTasks && (
                            <button
                              type="button"
                              aria-label={`Remove custom field ${k}`}
                              onClick={() => {
                                const next = { ...(task.customFields || {}) };
                                delete next[k];
                                void onUpdateTask(task.id, { customFields: next });
                              }}
                              className="text-slate-400 hover:text-rose-500"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {perms.canEditTasks && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const k = newFieldKey.trim();
                        const v = newFieldVal.trim();
                        if (!k || !v) return;
                        void onUpdateTask(task.id, { customFields: { ...(task.customFields || {}), [k]: v } });
                        setNewFieldKey('');
                        setNewFieldVal('');
                      }}
                      className="flex gap-1"
                    >
                      <input
                        aria-label="Custom field name"
                        value={newFieldKey}
                        onChange={(e) => setNewFieldKey(e.target.value)}
                        placeholder="Field"
                        className="w-24 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                      />
                      <input
                        aria-label="Custom field value"
                        value={newFieldVal}
                        onChange={(e) => setNewFieldVal(e.target.value)}
                        placeholder="Value"
                        className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-200/80 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950"
                      />
                      <button type="submit" aria-label="Add custom field" className="px-2 py-1 rounded-md bg-slate-200 dark:bg-slate-700 font-semibold">
                        <Plus className="w-3 h-3" />
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
