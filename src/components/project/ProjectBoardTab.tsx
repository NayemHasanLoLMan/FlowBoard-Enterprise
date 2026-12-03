import { useState } from 'react';
import { Kanban, Link2, List, Plus, Search } from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { BoardSubView, Permissions, Project, User } from '../../types';
import { formatDateShort, isOverdue } from '../../utils/dates';

interface ProjectBoardTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  boardSubView: BoardSubView;
  setBoardSubView: (v: BoardSubView) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  priorityFilter: string;
  setPriorityFilter: (p: string) => void;
  assigneeFilter: string;
  setAssigneeFilter: (a: string) => void;
  onOpenTask: (taskId: string) => void;
  onNewTask: (colId: string) => void;
  onMoveTask: (taskId: string, targetColId: string) => void;
}

export function ProjectBoardTab({
  project,
  users,
  perms,
  boardSubView,
  setBoardSubView,
  searchQuery,
  setSearchQuery,
  priorityFilter,
  setPriorityFilter,
  assigneeFilter,
  setAssigneeFilter,
  onOpenTask,
  onNewTask,
  onMoveTask,
}: ProjectBoardTabProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const doneColId = project.columns.find((c) => c.name.toLowerCase() === 'done')?.id;

  const filteredTasks = project.tasks.filter((t) => {
    if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
    if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (
        !t.title.toLowerCase().includes(q) &&
        !t.key.toLowerCase().includes(q) &&
        !(t.tags || []).some((tag) => tag.toLowerCase().includes(q))
      ) {
        return false;
      }
    }
    return true;
  });

  return (
    <div className="h-full flex flex-col">
      <div className="px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800/60 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks or tags..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none focus:border-indigo-500 w-48"
            />
          </div>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="text-xs py-1.5 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="text-xs py-1.5 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none"
          >
            <option value="all">All Assignees</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center bg-slate-200/70 dark:bg-slate-800 p-0.5 rounded-lg">
          <button
            onClick={() => setBoardSubView('kanban')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
              boardSubView === 'kanban' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600 dark:text-indigo-400' : 'text-slate-500'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" /> Board
          </button>
          <button
            onClick={() => setBoardSubView('list')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
              boardSubView === 'list' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600 dark:text-indigo-400' : 'text-slate-500'
            }`}
          >
            <List className="w-3.5 h-3.5" /> List
          </button>
        </div>
      </div>

      {boardSubView === 'kanban' ? (
        <div className="flex-1 overflow-x-auto p-4 lg:p-6 flex items-start gap-4">
          {project.columns.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.columnId === col.id);
            const totalInCol = project.tasks.filter((t) => t.columnId === col.id).length;
            const wipExceeded = col.wipLimit > 0 && totalInCol > col.wipLimit;
            const isOver = dragOverCol === col.id;

            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.id);
                }}
                onDragLeave={() => setDragOverCol((cur) => (cur === col.id ? null : cur))}
                onDrop={() => {
                  if (draggedId) onMoveTask(draggedId, col.id);
                  setDraggedId(null);
                  setDragOverCol(null);
                }}
                className={`w-76 shrink-0 flex flex-col max-h-full bg-slate-100/80 dark:bg-slate-900/60 rounded-2xl border transition-colors ${
                  isOver ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <div className="px-3.5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col.color }} />
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                      {col.name}
                    </h3>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                        wipExceeded
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {col.wipLimit > 0 ? `${totalInCol}/${col.wipLimit}` : totalInCol}
                    </span>
                  </div>
                  {perms.canEditTasks && (
                    <button
                      onClick={() => onNewTask(col.id)}
                      aria-label={`Add task to ${col.name}`}
                      className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-2.5 min-h-[100px]">
                  {colTasks.map((task) => {
                    const assignee = users.find((u) => u.id === task.assigneeId) || users[0];
                    const pMeta = PRIORITY_META[task.priority] || PRIORITY_META.medium;
                    const subs = task.subtasks || [];
                    const subsDone = subs.filter((s) => s.done).length;
                    const overdue = isOverdue(task.dueDate, task.columnId === doneColId);

                    return (
                      <div
                        key={task.id}
                        draggable={perms.canDragTasks}
                        onDragStart={() => setDraggedId(task.id)}
                        onDragEnd={() => {
                          setDraggedId(null);
                          setDragOverCol(null);
                        }}
                        onClick={() => onOpenTask(task.id)}
                        className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 shadow-xs hover:shadow-md transition-all cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-[11px] font-mono text-slate-400">{task.key}</span>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${pMeta.badge}`}>
                            {pMeta.label}
                          </span>
                        </div>
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug mb-2.5">
                          {task.title}
                        </h4>
                        <div className="flex flex-wrap gap-1 mb-2.5">
                          {(task.tags || []).map((tag) => (
                            <span
                              key={tag}
                              className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                            >
                              {tag}
                            </span>
                          ))}
                          {(task.blockedBy || []).length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[10px] font-semibold text-rose-600 dark:text-rose-300 flex items-center gap-0.5">
                              <Link2 className="w-2.5 h-2.5" /> Blocked
                            </span>
                          )}
                        </div>
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
                          <div className="flex items-center gap-2">
                            <span className={overdue ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                              {formatDateShort(task.dueDate)}
                            </span>
                            {subs.length > 0 && (
                              <span>
                                ✓ {subsDone}/{subs.length}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {task.storyPoints > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                                {task.storyPoints}pt
                              </span>
                            )}
                            <span
                              title={assignee.name}
                              className={`w-6 h-6 rounded-full ${assignee.color} text-white text-[10px] font-bold flex items-center justify-center`}
                            >
                              {assignee.initials}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-4 lg:p-6 overflow-auto">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 text-[11px] uppercase text-slate-500">
                  <th className="px-4 py-3">Key</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredTasks.map((t) => {
                  const col = project.columns.find((c) => c.id === t.columnId);
                  const u = users.find((x) => x.id === t.assigneeId) || users[0];
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onOpenTask(t.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <td className="px-4 py-3 font-mono text-slate-400">{t.key}</td>
                      <td className="px-4 py-3 font-semibold">{t.title}</td>
                      <td className="px-4 py-3">{col?.name}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${PRIORITY_META[t.priority]?.badge}`}>
                          {PRIORITY_META[t.priority]?.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">{u.name}</td>
                      <td className="px-4 py-3 text-slate-400">{formatDateShort(t.dueDate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
