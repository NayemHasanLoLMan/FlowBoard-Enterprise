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
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type { BoardColumn, BoardSubView, ColumnCategory, Permissions, PriorityId, Project, SwimlaneMode, Task, User } from '../../types';
import { formatDateShort, isOverdue, relDate } from '../../utils/dates';
import { isDoneColumnId } from '../../utils/financials';
import { matchesJql, parseJql } from '../../utils/jql';
import { isTaskActivelyBlocked } from '../../utils/scheduling';
import { IssueTypeIcon, PriorityIcon, StatusLozenge } from '../common/JiraPrimitives';
import { SegmentedControl } from '../common/UIPrimitives';

interface SortableCardProps {
  task: Task;
  project: Project;
  assignee?: User;
  canDrag: boolean;
  selected: boolean;
  onToggleSelect: (taskId: string) => void;
  onOpen: (taskId: string) => void;
}

const SortableTaskCard = React.memo(function SortableTaskCard({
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
  const release = task.fixVersionId ? (project.releases || []).find((r) => r.id === task.fixVersionId) : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group fb-glass fb-spotlight fb-card-interactive border rounded-xl p-3.5 ${
        selected
          ? 'border-indigo-500 ring-2 ring-indigo-500/30'
          : 'border-slate-200/80 dark:border-white/10'
      }`}
    >
      <div className="flex items-start justify-between gap-1.5 mb-2">
        <button
          type="button"
          onClick={() => onOpen(task.id)}
          className="flex-1 text-left text-[13px] font-medium text-slate-900 dark:text-slate-300 leading-snug hover:text-indigo-600 dark:hover:text-indigo-400 focus:outline-none focus:underline"
        >
          {task.title}
        </button>
        <div className="flex items-center gap-0.5 shrink-0">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(task.id)}
            aria-label={`Select ${task.key}`}
            className="w-3.5 h-3.5 rounded accent-indigo-600 cursor-pointer opacity-60 group-hover:opacity-100 transition-opacity"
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
        </div>
      </div>

      {(epic || release || activeBlocked || task.tags.length > 0) && (
        <div className="flex flex-wrap gap-1 mb-2.5">
          {epic && (
            <span
              className="inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded-md text-white"
              style={{ backgroundColor: epic.color }}
            >
              {epic.name}
            </span>
          )}
          {release && (
            <span className="inline-flex items-center text-xs font-mono font-semibold px-1.5 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              {release.name}
            </span>
          )}
          {activeBlocked && (
            <span className="inline-flex items-center gap-1 text-xs font-bold uppercase px-1.5 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
              <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
              Blocked
            </span>
          )}
          {task.tags.slice(0, 2).map((tag) => (
            <span key={tag} className="text-xs font-medium px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Classic Jira Card Footer */}
      <div className="flex items-center justify-between pt-1.5 text-xs text-slate-400">
        <div className="flex items-center gap-1.5 min-w-0">
          <IssueTypeIcon type={task.issueType} className="w-3 h-3" />
          <span className="font-mono font-semibold text-xs text-slate-500 dark:text-slate-400">{task.key}</span>
          {overdue && (
            <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">{formatDateShort(task.dueDate)}</span>
          )}
          {task.subtasks.length > 0 && (
            <span className="flex items-center gap-0.5" title="Subtasks">
              <CheckSquare className="w-3 h-3" aria-hidden="true" />
              {doneSubs}/{task.subtasks.length}
            </span>
          )}
          {task.comments.length > 0 && (
            <span className="flex items-center gap-0.5" title="Comments">
              <MessageSquare className="w-3 h-3" aria-hidden="true" />
              {task.comments.length}
            </span>
          )}
          {task.attachments?.length > 0 && (
            <span className="flex items-center gap-0.5" title="Attachments">
              <Paperclip className="w-3 h-3" aria-hidden="true" />
              {task.attachments.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <PriorityIcon priority={task.priority} />
          <span className="text-xs font-bold px-1.5 py-0.2 rounded-full bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-300">
            {task.storyPoints}
          </span>
          <span
            title={assignee?.name || 'Unassigned'}
            className={`w-5 h-5 rounded-full ${assignee?.color || 'bg-slate-500'} text-white text-xs font-bold flex items-center justify-center`}
          >
            {assignee?.initials || '?'}
          </span>
        </div>
      </div>
    </div>
  );
});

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
  onDeleteColumn?: (colId: string) => void;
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
  onDeleteColumn,
}: DroppableColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id, data: { type: 'column', columnId: column.id } });
  const wipExceeded = column.wipLimit > 0 && totalInColumn > column.wipLimit;

  return (
    <div
      ref={setNodeRef}
      className={`w-76 shrink-0 flex flex-col rounded-2xl border backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-200 ${
        isOver
          ? 'bg-indigo-500/12 border-indigo-500/60 ring-2 ring-indigo-500/30 shadow-[0_0_28px_rgba(200,82,37,0.2)]'
          : 'bg-slate-100/70 dark:bg-white/[0.03] border-slate-200/80 dark:border-white/8'
      }`}
    >
      <div className="px-3 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
            {column.name}
          </span>
          <span
            className={`text-xs font-semibold px-1.5 py-0.2 rounded-full ${
              wipExceeded
                ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-bold'
                : 'bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {tasks.length}
            {column.wipLimit > 0 ? ` / ${column.wipLimit}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          {perms.canEditProject && column.wipLimit > 0 && onToggleStrictWip && (
            <button
              type="button"
              onClick={() => onToggleStrictWip(column)}
              title={column.wipStrict ? 'Strict WIP enabled (blocks drops)' : 'Soft WIP (warning only)'}
              className={`text-xs font-semibold px-1.5 py-0.5 rounded-md ${
                column.wipStrict
                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                  : 'text-slate-400 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {column.wipStrict ? 'Strict' : 'Soft'}
            </button>
          )}
          {perms.canEditProject && onDeleteColumn && totalInColumn === 0 && project.columns.length > 2 && (
            <button
              type="button"
              onClick={() => onDeleteColumn(column.id)}
              aria-label={`Delete empty column ${column.name}`}
              title="Delete empty column"
              className="p-1 rounded-md text-slate-400 hover:text-rose-600"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
          {perms.canEditTasks && (
            <button
              type="button"
              onClick={() => onNewTask(column.id)}
              aria-label={`Add task to ${column.name}`}
              className="p-1 rounded-md hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-500"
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
  currentUserId?: string;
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
  onQuickCreateTask?: (payload: {
    title: string;
    assigneeId: string;
    dueDate: string;
    columnId: string;
    sprintId?: string;
  }) => Promise<void>;
  onUpdateTask?: (taskId: string, patch: Record<string, unknown>) => Promise<void>;
  onMoveTask: (taskId: string, targetColId: string, position?: number) => void;
  onBulkAction: (taskIds: string[], action: 'move' | 'priority' | 'assignee' | 'sprint' | 'delete', value?: string) => void;
  onToggleStrictWip: (col: BoardColumn) => void;
  onCreateColumn?: (payload: { name: string; category: ColumnCategory }) => Promise<void>;
  onDeleteColumn?: (colId: string) => void;
  onSaveView?: (view: { name: string; sprintFilter: string; priorityFilter: string; assigneeFilter: string; swimlane: SwimlaneMode; searchQuery: string }) => void;
  onDeleteView?: (viewId: string) => void;
  onOpenImportCsv?: () => void;
}

export function ProjectBoardTab({
  project,
  users,
  currentUserId,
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
  onQuickCreateTask,
  onUpdateTask,
  onMoveTask,
  onBulkAction,
  onToggleStrictWip,
  onCreateColumn,
  onDeleteColumn,
  onSaveView,
  onDeleteView,
  onOpenImportCsv,
}: ProjectBoardTabProps) {
  const activeSprint = project.sprints.find((s) => s.status === 'active');
  const [sprintFilter, setSprintFilter] = useState<string>(activeSprint?.id || 'all');
  const [swimlane, setSwimlane] = useState<SwimlaneMode>('none');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [savingViewName, setSavingViewName] = useState('');
  const [showSaveView, setShowSaveView] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  const activeFilterCount =
    (priorityFilter !== 'all' ? 1 : 0) +
    (assigneeFilter !== 'all' ? 1 : 0) +
    (swimlane !== 'none' ? 1 : 0) +
    (sprintFilter !== (activeSprint?.id || 'all') ? 1 : 0);

  const nonViewers = useMemo(() => users.filter((u) => u.role !== 'viewer'), [users]);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickAssignee, setQuickAssignee] = useState(() => nonViewers[0]?.id || '');
  const [quickDue, setQuickDue] = useState(() => relDate(7));
  const [quickSaving, setQuickSaving] = useState(false);

  const [showAddCol, setShowAddCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColCategory, setNewColCategory] = useState<ColumnCategory>('in_progress');
  const parsedJql = useMemo(() => parseJql(searchQuery), [searchQuery]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onQuickCreateTask || !quickTitle.trim() || quickSaving) return;
    const targetAssignee = quickAssignee || nonViewers[0]?.id;
    if (!targetAssignee) return;
    const todoCol = project.columns.find((c) => c.category === 'todo') ?? project.columns[0];
    if (!todoCol) return;
    const targetSprint =
      sprintFilter !== 'all' && sprintFilter !== 'backlog'
        ? sprintFilter
        : sprintFilter === 'backlog'
        ? undefined
        : activeSprint?.id;
    setQuickSaving(true);
    try {
      await onQuickCreateTask({
        title: quickTitle.trim(),
        assigneeId: targetAssignee,
        dueDate: quickDue || relDate(7),
        columnId: todoCol.id,
        sprintId: targetSprint,
      });
      setQuickTitle('');
    } finally {
      setQuickSaving(false);
    }
  };

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const filteredTasks = useMemo(() => {
    return project.tasks
      .filter((t) => {
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
        if (assigneeFilter !== 'all' && t.assigneeId !== assigneeFilter) return false;
        if (sprintFilter === 'backlog' && t.sprintId) return false;
        if (sprintFilter !== 'all' && sprintFilter !== 'backlog' && t.sprintId !== sprintFilter) return false;
        if (!matchesJql(t, parsedJql, project, userMap)) return false;
        return true;
      })
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  }, [project, userMap, priorityFilter, assigneeFilter, sprintFilter, parsedJql]);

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
              className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              + Save Current View
            </button>
          )
        )}
      </div>

      {/* Streamlined Board Toolbar: Search/JQL + Avatar Facepile + Collapsible Filter Shelf + Sliding View Toggle */}
      <div className="px-4 lg:px-6 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 shrink-0 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                aria-label="Filter tasks or run JQL query"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder='Search or JQL (e.g. type = bug AND priority = high)...'
                className={`pl-8 pr-3 h-8 text-xs rounded-lg border bg-slate-50 dark:bg-slate-950 w-56 sm:w-72 focus:outline-none focus:ring-2 ${
                  parsedJql.error
                    ? 'border-rose-400 focus:ring-rose-400'
                    : parsedJql.isQuery
                    ? 'border-indigo-500 focus:ring-indigo-500/40 font-mono'
                    : 'border-slate-200 dark:border-slate-800 focus:ring-indigo-500/40'
                }`}
              />
              {parsedJql.error && (
                <div className="absolute left-0 top-full mt-1 z-30 px-2 py-1 rounded-md bg-rose-600 text-white text-xs shadow-md whitespace-nowrap">
                  {parsedJql.error}
                </div>
              )}
            </div>

            {/* Avatar Facepile Quick-Filter */}
            <div className="hidden sm:flex items-center -space-x-1.5 pl-1" aria-label="Filter by assignee avatar">
              {nonViewers.slice(0, 5).map((u) => {
                const active = assigneeFilter === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    title={`Filter by ${u.name}`}
                    aria-pressed={active}
                    onClick={() => setAssigneeFilter((prev) => (prev === u.id ? 'all' : u.id))}
                    className={`w-7 h-7 rounded-full ${u.color} text-white text-xs font-medium flex items-center justify-center border-2 transition-transform hover:z-10 hover:scale-105 ${
                      active ? 'border-indigo-500 ring-2 ring-indigo-500/40 z-10 scale-105' : 'border-white dark:border-slate-900'
                    }`}
                  >
                    {u.initials}
                  </button>
                );
              })}
            </div>

            {currentUserId && (
              <button
                type="button"
                aria-pressed={assigneeFilter === currentUserId}
                onClick={() => setAssigneeFilter((prev) => (prev === currentUserId ? 'all' : currentUserId))}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                  assigneeFilter === currentUserId
                    ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border-indigo-500/35'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Only My Issues
              </button>
            )}

            <button
              type="button"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium border transition-colors ${
                showFilters || activeFilterCount > 0
                  ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border-indigo-500/35'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.6} aria-hidden="true" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="font-mono text-xs px-1.5 py-0.2 rounded-full bg-indigo-600 text-white tabular-nums">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {perms.canEditTasks && onQuickCreateTask && nonViewers.length > 0 && (
              <button
                type="button"
                aria-expanded={showQuickAdd}
                onClick={() => setShowQuickAdd((v) => !v)}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium border transition-colors ${
                  showQuickAdd
                    ? 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border-indigo-500/35'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.8} aria-hidden="true" />
                <span>Quick add</span>
              </button>
            )}

            {perms.canEditTasks && onOpenImportCsv && (
              <button
                type="button"
                onClick={onOpenImportCsv}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-medium border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.6} aria-hidden="true" />
                <span>Import CSV</span>
              </button>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 h-8 px-2 rounded-lg text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <X className="w-3 h-3" /> Clear
              </button>
            )}
          </div>

          <SegmentedControl
            ariaLabel="Board layout mode"
            value={boardSubView}
            onChange={setBoardSubView}
            options={[
              { value: 'kanban', label: 'Kanban', icon: Kanban },
              { value: 'list', label: 'List', icon: List },
            ]}
          />
        </div>

        {/* Smooth Collapsible Filter Shelf (Progressive Disclosure) */}
        <div className="fb-collapse" data-open={showFilters}>
          <div className="fb-collapse-inner">
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by sprint"
                value={sprintFilter}
                onChange={(e) => setSprintFilter(e.target.value)}
                className="text-xs h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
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
                className="text-xs h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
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
                className="text-xs h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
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
                  className="text-xs h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="none">No Swimlanes</option>
                  <option value="priority">Swimlane: Priority</option>
                  <option value="assignee">Swimlane: Assignee</option>
                  <option value="epic">Swimlane: Epic</option>
                </select>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Inline Quick Task Creation Bar (reclaims 56px vertical board space when closed) */}
      {perms.canEditTasks && onQuickCreateTask && nonViewers.length > 0 && (
        <div className="fb-collapse shrink-0" data-open={showQuickAdd}>
          <div className="fb-collapse-inner">
            <form
              onSubmit={(e) => void handleQuickAdd(e)}
              className="px-4 lg:px-6 py-2.5 bg-slate-50/80 dark:bg-slate-900/60 border-b border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs"
            >
              <Plus className="w-4 h-4 text-indigo-500 shrink-0" aria-hidden="true" />
              <input
                aria-label="Quick add task title"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quick add task — type title and press Enter..."
                className="flex-1 min-w-[200px] h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <select
                aria-label="Quick task assignee"
                value={quickAssignee || nonViewers[0]?.id || ''}
                onChange={(e) => setQuickAssignee(e.target.value)}
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              >
                {nonViewers.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Quick task due date"
                value={quickDue}
                onChange={(e) => setQuickDue(e.target.value)}
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <button
                type="submit"
                disabled={!quickTitle.trim() || quickSaving}
                className="fb-btn-primary !h-9 !px-4 !text-xs"
              >
                {quickSaving ? 'Adding...' : 'Quick Add'}
              </button>
            </form>
          </div>
        </div>
      )}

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
                  <div className="text-xs font-medium text-slate-500 px-1">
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
                        onDeleteColumn={onDeleteColumn}
                      />
                    );
                  })}

                  {/* Jira Inline Add Column (+) */}
                  {swimlane === 'none' && perms.canEditProject && onCreateColumn && (
                    showAddCol ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newColName.trim()) return;
                          void onCreateColumn({ name: newColName.trim(), category: newColCategory }).then(() => {
                            setNewColName('');
                            setShowAddCol(false);
                          });
                        }}
                        className="w-64 shrink-0 p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-2 text-xs"
                      >
                        <input
                          required
                          autoFocus
                          aria-label="New column name"
                          value={newColName}
                          onChange={(e) => setNewColName(e.target.value)}
                          placeholder="Column name (e.g. QA)..."
                          className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                        <select
                          aria-label="Column workflow category"
                          value={newColCategory}
                          onChange={(e) => setNewColCategory(e.target.value as ColumnCategory)}
                          className="w-full px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          <option value="todo">Category: TO DO</option>
                          <option value="in_progress">Category: IN PROGRESS</option>
                          <option value="review">Category: IN REVIEW</option>
                          <option value="done">Category: DONE</option>
                        </select>
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => setShowAddCol(false)} className="px-2 py-1 rounded-md text-slate-500">
                            Cancel
                          </button>
                          <button type="submit" className="px-2.5 py-1 rounded-md bg-indigo-600 text-white font-semibold">
                            Add
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAddCol(true)}
                        aria-label="Add board column"
                        className="w-10 h-10 shrink-0 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-600 text-slate-500 hover:text-indigo-600 flex items-center justify-center"
                        title="Add Column"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
            <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
              {activeDragTask && (
                <div className="w-72 bg-white dark:bg-slate-900 border border-indigo-600 rounded-xl p-3 shadow-2xl rotate-[1.2deg] scale-[1.02] cursor-grabbing">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      <IssueTypeIcon type={activeDragTask.issueType} className="w-3 h-3" />
                      {activeDragTask.key}
                    </span>
                    <span className="font-mono text-xs font-medium px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                      {activeDragTask.storyPoints} pts
                    </span>
                  </div>
                  <div className="text-[13px] font-medium text-slate-900 dark:text-slate-100 mt-1.5 leading-snug">
                    {activeDragTask.title}
                  </div>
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
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-400">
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
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5 font-mono text-slate-500 dark:text-slate-400">
                            <IssueTypeIcon type={t.issueType} className="w-3 h-3" />
                            <span>{t.key}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => onOpenTask(t.id)}
                            className="font-semibold text-left hover:text-indigo-600 dark:hover:text-indigo-400 focus:outline-none focus:underline"
                          >
                            {t.title}
                          </button>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {activeBlocked && (
                              <span className="text-xs px-1.5 py-0.2 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300 font-semibold">
                                Blocked
                              </span>
                            )}
                            {t.tags.map((tag) => (
                              <span key={tag} className="text-xs px-1.5 py-0.2 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          {perms.canDragTasks ? (
                            <select
                              aria-label={`Status for ${t.key}`}
                              value={t.columnId}
                              onChange={(e) => onMoveTask(t.id, e.target.value)}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold uppercase"
                            >
                              {project.columns.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                          ) : (
                            <StatusLozenge category={col?.category || 'todo'} label={col?.name || '—'} />
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {perms.canEditTasks && onUpdateTask ? (
                            <select
                              aria-label={`Priority for ${t.key}`}
                              value={t.priority}
                              onChange={(e) => void onUpdateTask(t.id, { priority: e.target.value as PriorityId })}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold"
                            >
                              <option value="urgent">Urgent</option>
                              <option value="high">High</option>
                              <option value="medium">Medium</option>
                              <option value="low">Low</option>
                            </select>
                          ) : (
                            <PriorityIcon priority={t.priority} showLabel />
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          {perms.canEditTasks && onUpdateTask ? (
                            <select
                              aria-label={`Assignee for ${t.key}`}
                              value={t.assigneeId}
                              onChange={(e) => void onUpdateTask(t.id, { assigneeId: e.target.value })}
                              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                            >
                              {nonViewers.map((u) => (
                                <option key={u.id} value={u.id}>{u.name}</option>
                              ))}
                            </select>
                          ) : (
                            <span>{assignee?.name || 'Unassigned'}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono">
                          {perms.canEditTasks && onUpdateTask ? (
                            <input
                              type="number"
                              min={0}
                              max={100}
                              aria-label={`Story points for ${t.key}`}
                              defaultValue={t.storyPoints}
                              onBlur={(e) => {
                                const pts = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
                                if (pts !== t.storyPoints) void onUpdateTask(t.id, { storyPoints: pts });
                              }}
                              className="w-12 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-center"
                            />
                          ) : (
                            t.storyPoints
                          )}
                        </td>
                        <td className={`py-2.5 px-3 ${overdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                          {perms.canEditTasks && onUpdateTask ? (
                            <input
                              type="date"
                              aria-label={`Due date for ${t.key}`}
                              value={t.dueDate}
                              onChange={(e) => {
                                if (e.target.value) void onUpdateTask(t.id, { dueDate: e.target.value });
                              }}
                              className="px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                            />
                          ) : (
                            formatDateShort(t.dueDate)
                          )}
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
