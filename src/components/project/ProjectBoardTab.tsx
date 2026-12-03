import React, { useMemo, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  CheckSquare,
  GripVertical,
  Kanban,
  List,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { BoardColumn, BoardSubView, Permissions, Project, SwimlaneMode, Task, User } from '../../types';
import { formatDateShort, isOverdue } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { isTaskActivelyBlocked } from '../../utils/scheduling';

interface SortableCardProps {
  task: Task;
  project: Project;
  assignee?: User;
  canDrag: boolean;
  selected: boolean;
  onToggleSelect: (taskId: string) => void;
  onOpen: (taskId: string) => void;
}

function SortableTaskCard({
  task,
  project,
  assignee,
  canDrag,
  selected,
  onToggleSelect,
  onOpen,
}: SortableCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    data: { type: 'task', columnId: task.columnId },
    disabled: !canDrag,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  const isDone = isDoneColumnId(project, task.columnId);
  const overdue = isOverdue(task.dueDate, isDone);
  const activeBlocked = isTaskActivelyBlocked(project, task);
  const doneSubs = task.subtasks.filter((s) => s.done).length;
  const epic = task.epicId ? project.epics.find((e) => e.id === task.epicId) : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group bg-white dark:bg-slate-900 border rounded-xl p-3 shadow-xs hover:shadow-md transition-all ${
        selected
          ? 'border-indigo-500 ring-2 ring-indigo-500/20'
          : 'border-slate-200/80 dark:border-slate-800 hover:border-indigo-400'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(task.id)}
            aria-label={`Select ${task.key}`}
            className="w-3.5 h-3.5 rounded accent-indigo-600 cursor-pointer"
          />
          {canDrag && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Drag ${task.key}`}
              className="p-0.5 text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing touch-none"
            >
              <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          <span className="text-[11px] font-mono text-slate-400">{task.key}</span>
        </div>
        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PRIORITY_META[task.priority].badge}`}>
          {PRIORITY_META[task.priority].label}
        </span>
      </div>

      <button
        type="button"
        onClick={() => onOpen(task.id)}
        className="w-full text-left text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug mb-2 hover:text-indigo-600 dark:hover:text-indigo-400 focus:outline-none focus:underline"
      >
        {task.title}
      </button>

      {epic && (
        <div className="mb-2">
          <span
            className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md text-white"
            style={{ backgroundColor: epic.color }}
          >
            {epic.name}
          </span>
        </div>
      )}

      {(task.tags.length > 0 || activeBlocked) && (
        <div className="flex flex-wrap gap-1 mb-2.5">
          {activeBlocked && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
              <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
              Blocked
            </span>
          )}
          {task.tags.map((tag) => (
            <span key={tag} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {tag}
            </span>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
        <div className="flex items-center gap-2">
          <span className={overdue ? 'text-rose-500 font-semibold' : ''}>{formatDateShort(task.dueDate)}</span>
          {task.subtasks.length > 0 && (
            <span className="flex items-center gap-0.5">
              <CheckSquare className="w-3 h-3" aria-hidden="true" />
              {doneSubs}/{task.subtasks.length}
            </span>
          )}
          {task.comments.length > 0 && (
            <span className="flex items-center gap-0.5">
              <MessageSquare className="w-3 h-3" aria-hidden="true" />
              {task.comments.length}
            </span>
          )}
          {task.attachments?.length > 0 && (
            <span className="flex items-center gap-0.5">
              <Paperclip className="w-3 h-3" aria-hidden="true" />
              {task.attachments.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
            {task.storyPoints}pt
          </span>
          <span
            title={assignee?.name || 'Unassigned'}
            className={`w-5 h-5 rounded-full ${assignee?.color || 'bg-slate-500'} text-white text-[9px] font-bold flex items-center justify-center`}
          >
            {assignee?.initials || '?'}
          </span>
        </div>
      </div>
    </div>
  );
}

interface DroppableColumnProps {
  column: BoardColumn;
  totalInColumn: number;
  tasks: Task[];
  project: Project;
  userMap: Map<string, User>;
  perms: Permissions;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onOpenTask: (id: string) => void;
  onNewTask: (colId: string) => void;
  onToggleStrictWip?: (col: BoardColumn) => void;
}

function DroppableColumn({
  column,
  totalInColumn,
  tasks,
  project,
  userMap,
  perms,
  selectedIds,
  onToggleSelect,
  onOpenTask,
  onNewTask,
  onToggleStrictWip,
}: DroppableColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, data: { type: 'column', columnId: column.id } });
  const wipExceeded = column.wipLimit > 0 && totalInColumn > column.wipLimit;

  return (
    <div
      ref={setNodeRef}
      className={`w-76 shrink-0 flex flex-col rounded-2xl border transition-colors ${
        isOver
          ? 'bg-indigo-50/70 dark:bg-indigo-500/10 border-indigo-400'
          : 'bg-slate-100/70 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-800'
      }`}
    >
      <div className="px-3.5 py-3 flex items-center justify-between border-b border-slate-200/60 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: column.color }} aria-hidden="true" />
          <span className="text-xs font-bold truncate">{column.name}</span>
          <span
            className={`text-[11px] font-mono px-1.5 py-0.5 rounded-md ${
              wipExceeded
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold'
                : 'bg-white dark:bg-slate-800 text-slate-500'
            }`}
          >
            {tasks.length}
            {column.wipLimit > 0 ? `/${column.wipLimit}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {perms.canEditProject && column.wipLimit > 0 && onToggleStrictWip && (
            <button
              type="button"
              onClick={() => onToggleStrictWip(column)}
              title={column.wipStrict ? 'Strict WIP enabled (blocks drops)' : 'Soft WIP (warning only)'}
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                column.wipStrict
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                  : 'text-slate-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {column.wipStrict ? 'Strict' : 'Soft'}
            </button>
          )}
          {perms.canEditTasks && (
            <button
              type="button"
              onClick={() => onNewTask(column.id)}
              aria-label={`Add task to ${column.name}`}
              className="p-1 rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-500"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <div className="p-2.5 space-y-2.5 flex-1 overflow-y-auto min-h-[120px]">
          {tasks.map((t) => (
            <SortableTaskCard
              key={t.id}
              task={t}
              project={project}
              assignee={userMap.get(t.assigneeId)}
              canDrag={perms.canDragTasks}
              selected={selectedIds.has(t.id)}
              onToggleSelect={onToggleSelect}
              onOpen={onOpenTask}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}

interface ProjectBoardTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  boardSubView: BoardSubView;
  setBoardSubView: React.Dispatch<React.SetStateAction<BoardSubView>>;
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  priorityFilter: string;
  setPriorityFilter: React.Dispatch<React.SetStateAction<string>>;
  assigneeFilter: string;
  setAssigneeFilter: React.Dispatch<React.SetStateAction<string>>;
  onOpenTask: (taskId: string) => void;
  onNewTask: (colId: string) => void;
  onMoveTask: (taskId: string, targetColId: string, position?: number) => void;
  onBulkAction: (taskIds: string[], action: 'move' | 'priority' | 'assignee' | 'sprint' | 'delete', value?: string) => void;
  onToggleStrictWip: (col: BoardColumn) => void;
  onSaveView?: (view: { name: string; sprintFilter: string; priorityFilter: string; assigneeFilter: string; swimlane: SwimlaneMode; searchQuery: string }) => void;
  onDeleteView?: (viewId: string) => void;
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
  onBulkAction,
  onToggleStrictWip,
  onSaveView,
  onDeleteView,
}: ProjectBoardTabProps) {
  const activeSprint = project.sprints.find((s) => s.status === 'active');
  const [sprintFilter, setSprintFilter] = useState<string>(activeSprint?.id || 'all');
  const [swimlane, setSwimlane] = useState<SwimlaneMode>('none');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [savingViewName, setSavingViewName] = useState('');
  const [showSaveView, setShowSaveView] = useState(false);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return project.tasks
      .filter((t) => {
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
        if (sprintFilter === 'backlog' && t.sprintId) return false;
        if (sprintFilter !== 'all' && sprintFilter !== 'backlog' && t.sprintId !== sprintFilter) return false;
        if (q) {
          return (
            t.title.toLowerCase().includes(q) ||
            t.key.toLowerCase().includes(q) ||
            (t.tags || []).some((tag) => tag.toLowerCase().includes(q))
          );
        }
        return true;
      })
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [project.tasks, searchQuery, priorityFilter, assigneeFilter, sprintFilter]);

  const tasksByColumn = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const c of project.columns) map.set(c.id, []);
    for (const t of filteredTasks) {
      const list = map.get(t.columnId);
      if (list) list.push(t);
    }
    return map;
  }, [project.columns, filteredTasks]);

  const totalByColumn = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of project.tasks) {
      map.set(t.columnId, (map.get(t.columnId) || 0) + 1);
    }
    return map;
  }, [project.tasks]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || priorityFilter !== 'all' || assigneeFilter !== 'all' || sprintFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setPriorityFilter('all');
    setAssigneeFilter('all');
    setSprintFilter('all');
  };

  const toggleSelect = (taskId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || !perms.canDragTasks) return;

    const draggedId = String(active.id);
    const overId = String(over.id);
    if (draggedId === overId) return;

    const overIsCol = project.columns.some((c) => c.id === overId);
    if (overIsCol) {
      onMoveTask(draggedId, overId);
      return;
    }

    const overTask = project.tasks.find((t) => t.id === overId);
    if (overTask) {
      const targetColTasks = (tasksByColumn.get(overTask.columnId) || []).filter((t) => t.id !== draggedId);
      const targetIdx = targetColTasks.findIndex((t) => t.id === overId);
      onMoveTask(draggedId, overTask.columnId, targetIdx >= 0 ? targetIdx : targetColTasks.length);
    }
  };

  const swimlaneGroups = useMemo(() => {
    if (swimlane === 'none') return [{ key: 'all', label: '', tasks: filteredTasks }];
    const groups = new Map<string, { key: string; label: string; tasks: Task[] }>();
    for (const t of filteredTasks) {
      let key = 'unassigned';
      let label = 'Unassigned';
      if (swimlane === 'priority') {
        key = t.priority;
        label = `Priority: ${PRIORITY_META[t.priority].label}`;
      } else if (swimlane === 'assignee') {
        key = t.assigneeId;
        label = userMap.get(t.assigneeId)?.name || 'Unassigned';
      } else if (swimlane === 'epic') {
        const ep = project.epics.find((e) => e.id === t.epicId);
        key = ep?.id || 'no-epic';
        label = ep ? `Epic: ${ep.name}` : 'No Epic';
      }
      if (!groups.has(key)) groups.set(key, { key, label, tasks: [] });
      groups.get(key)!.tasks.push(t);
    }
    return Array.from(groups.values());
  }, [swimlane, filteredTasks, userMap, project.epics]);

  const activeDragTask = activeDragId ? project.tasks.find((t) => t.id === activeDragId) : null;

  return (
    <div className="flex flex-col h-full">
      {/* Active Sprint Banner + Saved Views */}
      <div className="px-4 lg:px-6 py-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {activeSprint && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold">
              Active: {activeSprint.name}
              {activeSprint.goal && <span className="font-normal text-indigo-600/80 dark:text-indigo-300/80">— {activeSprint.goal}</span>}
            </span>
          )}
          {(project.savedViews || []).map((sv) => (
            <span
              key={sv.id}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => {
                  setSprintFilter(sv.sprintFilter);
                  setPriorityFilter(sv.priorityFilter);
                  setAssigneeFilter(sv.assigneeFilter);
                  setSwimlane(sv.swimlane);
                  setSearchQuery(sv.searchQuery);
                }}
                className="font-medium hover:text-indigo-600"
              >
                {sv.name}
              </button>
              {perms.canEditTasks && onDeleteView && (
                <button
                  type="button"
                  aria-label={`Delete saved view ${sv.name}`}
                  onClick={() => onDeleteView(sv.id)}
                  className="text-slate-400 hover:text-rose-500"
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
        {perms.canEditTasks && onSaveView && (
          showSaveView ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!savingViewName.trim()) return;
                onSaveView({
                  name: savingViewName.trim(),
                  sprintFilter,
                  priorityFilter,
                  assigneeFilter,
                  swimlane,
                  searchQuery,
                });
                setSavingViewName('');
                setShowSaveView(false);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                aria-label="Saved view name"
                value={savingViewName}
                onChange={(e) => setSavingViewName(e.target.value)}
                placeholder="View name..."
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-32"
              />
              <button type="submit" className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold">
                Save
              </button>
              <button type="button" onClick={() => setShowSaveView(false)} className="text-slate-400 hover:text-slate-600">
                ×
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setShowSaveView(true)}
              className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              + Save Current View
            </button>
          )
        )}
      </div>

      {/* Toolbar */}
      <div className="px-4 lg:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              aria-label="Filter tasks by title, key, or tag"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter tasks..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 w-44 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            aria-label="Filter by sprint"
            value={sprintFilter}
            onChange={(e) => setSprintFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="all">All Sprints</option>
            <option value="backlog">Backlog Only</option>
            {project.sprints.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          <select
            aria-label="Filter by assignee"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          >
            <option value="all">All Assignees</option>
            {users.filter((u) => u.role !== 'viewer').map((u) => (
              <option key={u.id} value={u.id}>{u.name}</option>
            ))}
          </select>

          {boardSubView === 'kanban' && (
            <select
              aria-label="Group by swimlane"
              value={swimlane}
              onChange={(e) => setSwimlane(e.target.value as SwimlaneMode)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="none">No Swimlanes</option>
              <option value="priority">Swimlane: Priority</option>
              <option value="assignee">Swimlane: Assignee</option>
              <option value="epic">Swimlane: Epic</option>
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              <X className="w-3 h-3" /> Clear
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          <button
            type="button"
            aria-pressed={boardSubView === 'kanban'}
            onClick={() => setBoardSubView('kanban')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 ${
              boardSubView === 'kanban' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600' : 'text-slate-500'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" aria-hidden="true" /> Kanban
          </button>
          <button
            type="button"
            aria-pressed={boardSubView === 'list'}
            onClick={() => setBoardSubView('list')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1 ${
              boardSubView === 'list' ? 'bg-white dark:bg-slate-900 shadow-xs text-indigo-600' : 'text-slate-500'
            }`}
          >
            <List className="w-3.5 h-3.5" aria-hidden="true" /> List
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && perms.canEditTasks && (
        <div className="px-4 lg:px-6 py-2 bg-indigo-50 dark:bg-indigo-500/15 border-b border-indigo-200 dark:border-indigo-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-indigo-700 dark:text-indigo-300">
            {selectedIds.size} task(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Bulk move selected tasks to column"
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                onBulkAction(Array.from(selectedIds), 'move', e.target.value);
                setSelectedIds(new Set());
              }}
              className="px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="">Move to column...</option>
              {project.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select
              aria-label="Bulk set priority"
              defaultValue=""
              onChange={(e) => {
                if (!e.target.value) return;
                onBulkAction(Array.from(selectedIds), 'priority', e.target.value);
                setSelectedIds(new Set());
              }}
              className="px-2 py-1 rounded-lg border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="">Set priority...</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            {perms.canDeleteTask && (
              <button
                type="button"
                onClick={() => {
                  onBulkAction(Array.from(selectedIds), 'delete');
                  setSelectedIds(new Set());
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold"
              >
                <Trash2 className="w-3 h-3" /> Delete
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-2 py-1 text-slate-600 dark:text-slate-300 hover:underline"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {boardSubView === 'kanban' ? (
        <div className="flex-1 overflow-auto p-4 lg:p-6 space-y-6">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            {swimlaneGroups.map((group) => (
              <div key={group.key} className="space-y-2">
                {group.label && (
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                    {group.label} ({group.tasks.length})
                  </div>
                )}
                <div className="flex gap-4 overflow-x-auto pb-2 items-start">
                  {project.columns.map((col) => {
                    const colTasks =
                      swimlane === 'none'
                        ? tasksByColumn.get(col.id) || []
                        : group.tasks.filter((t) => t.columnId === col.id);
                    return (
                      <DroppableColumn
                        key={`${group.key}-${col.id}`}
                        column={col}
                        totalInColumn={totalByColumn.get(col.id) || 0}
                        tasks={colTasks}
                        project={project}
                        userMap={userMap}
                        perms={perms}
                        selectedIds={selectedIds}
                        onToggleSelect={toggleSelect}
                        onOpenTask={onOpenTask}
                        onNewTask={onNewTask}
                        onToggleStrictWip={onToggleStrictWip}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
            <DragOverlay>
              {activeDragTask && (
                <div className="w-72 bg-white dark:bg-slate-900 border-2 border-indigo-500 rounded-xl p-3 shadow-2xl">
                  <div className="text-[11px] font-mono text-slate-400">{activeDragTask.key}</div>
                  <div className="text-xs font-bold mt-1">{activeDragTask.title}</div>
                </div>
              )}
            </DragOverlay>
          </DndContext>
        </div>
      ) : (
        <div className="flex-1 overflow-auto p-4 lg:p-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-3 px-3 w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all visible tasks"
                        checked={filteredTasks.length > 0 && filteredTasks.every((t) => selectedIds.has(t.id))}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? new Set(filteredTasks.map((t) => t.id)) : new Set())
                        }
                        className="rounded accent-indigo-600"
                      />
                    </th>
                    <th className="py-3 px-3">Key</th>
                    <th className="py-3 px-3">Task &amp; Tags</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Priority</th>
                    <th className="py-3 px-3">Assignee</th>
                    <th className="py-3 px-3">Pts</th>
                    <th className="py-3 px-3">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredTasks.map((t) => {
                    const col = project.columns.find((c) => c.id === t.columnId);
                    const assignee = userMap.get(t.assigneeId);
                    const isDone = isDoneColumnId(project, t.columnId);
                    const overdue = isOverdue(t.dueDate, isDone);
                    const activeBlocked = isTaskActivelyBlocked(project, t);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${t.key}`}
                            checked={selectedIds.has(t.id)}
                            onChange={() => toggleSelect(t.id)}
                            className="rounded accent-indigo-600"
                          />
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-400">{t.key}</td>
                        <td className="py-3 px-3">
                          <button
                            type="button"
                            onClick={() => onOpenTask(t.id)}
                            className="font-semibold text-left hover:text-indigo-600 dark:hover:text-indigo-400 focus:outline-none focus:underline"
                          >
                            {t.title}
                          </button>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {activeBlocked && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-semibold">
                                Blocked
                              </span>
                            )}
                            {t.tags.map((tag) => (
                              <span key={tag} className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3 px-3">{col?.name || '—'}</td>
                        <td className="py-3 px-3">
                          <span className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${PRIORITY_META[t.priority].badge}`}>
                            {PRIORITY_META[t.priority].label}
                          </span>
                        </td>
                        <td className="py-3 px-3">{assignee?.name || 'Unassigned'}</td>
                        <td className="py-3 px-3 font-mono">{t.storyPoints}</td>
                        <td className={`py-3 px-3 ${overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                          {formatDateShort(t.dueDate)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
