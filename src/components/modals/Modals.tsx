import { useState } from 'react';
import { ModalShell } from '../common/ModalShell';
import type { IssueSeverity, IssueType, PriorityId, Project, Task, User } from '../../types';
import { relDate } from '../../utils/dates';

export function NewTaskModal({
  project,
  users,
  defaultCol,
  onClose,
  onCreate,
}: {
  project: Project;
  users: User[];
  defaultCol: string | null;
  onClose: () => void;
  onCreate: (task: Omit<Task, 'id' | 'key' | 'blockedBy' | 'subtasks' | 'timeLogs' | 'comments'>) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState(defaultCol || project.columns[0].id);
  const [priority, setPriority] = useState<PriorityId>('medium');
  const [assigneeId, setAssigneeId] = useState(users[0].id);
  const [dueDate, setDueDate] = useState(relDate(5));
  const [storyPoints, setStoryPoints] = useState(3);
  const [tagsRaw, setTagsRaw] = useState('');

  return (
    <ModalShell title="Create New Task" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const tags = tagsRaw
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
          onCreate({
            title: title.trim(),
            description: description.trim(),
            columnId,
            priority,
            assigneeId,
            startDate: relDate(0),
            dueDate,
            storyPoints: Math.max(0, Number(storyPoints) || 0),
            tags,
          });
        }}
        className="space-y-3 text-xs"
      >
        <input
          required
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Task title *"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none focus:border-indigo-500"
        />
        <textarea
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description..."
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none focus:border-indigo-500"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            value={columnId}
            onChange={(e) => setColumnId(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {project.columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as PriorityId)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          />
          <input
            type="number"
            min={0}
            max={34}
            value={storyPoints}
            onChange={(e) => setStoryPoints(parseInt(e.target.value, 10) || 0)}
            placeholder="Story Points"
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          />
          <input
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="Tags (comma-separated)"
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
            Create Task
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

const PROJECT_COLORS = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#0ea5e9'];

export function NewProjectModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (payload: { name: string; key: string; color: string; totalBudget: number; charter: string }) => void;
}) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [totalBudget, setTotalBudget] = useState('100000');
  const [charter, setCharter] = useState('');

  return (
    <ModalShell title="Create New Project" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onCreate({
            name: name.trim(),
            key: (key.trim() || 'PRJ').toUpperCase(),
            color,
            totalBudget: Math.max(0, Number(totalBudget) || 50000),
            charter: charter.trim(),
          });
        }}
        className="space-y-3 text-xs"
      >
        <input
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Project Name *"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            required
            maxLength={4}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Key (e.g. CRM)"
            className="px-3 py-2 uppercase rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
          />
          <input
            type="number"
            min={0}
            value={totalBudget}
            onChange={(e) => setTotalBudget(e.target.value)}
            placeholder="Budget ($)"
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
          />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-slate-500">Color:</span>
          {PROJECT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              style={{ backgroundColor: c }}
              aria-label={`Color ${c}`}
              className={`w-5 h-5 rounded-full transition-transform ${color === c ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110' : ''}`}
            />
          ))}
        </div>
        <textarea
          rows={2}
          value={charter}
          onChange={(e) => setCharter(e.target.value)}
          placeholder="Project charter / scope..."
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
            Create Project
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function NewIssueModal({
  users,
  tasks,
  onClose,
  onCreate,
}: {
  users: User[];
  tasks: Task[];
  onClose: () => void;
  onCreate: (payload: {
    title: string;
    type: IssueType;
    severity: IssueSeverity;
    assigneeId: string;
    linkedTaskKey: string;
    notes: string;
  }) => void;
}) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<IssueType>('Bug');
  const [severity, setSeverity] = useState<IssueSeverity>('high');
  const [assigneeId, setAssigneeId] = useState(users[0].id);
  const [linkedTaskKey, setLinkedTaskKey] = useState(tasks[0]?.key || '');
  const [notes, setNotes] = useState('');

  return (
    <ModalShell title="Report Issue or Risk" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          onCreate({ title: title.trim(), type, severity, assigneeId, linkedTaskKey, notes: notes.trim() });
        }}
        className="space-y-3 text-xs"
      >
        <input
          required
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Issue / Risk title *"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            value={type}
            onChange={(e) => setType(e.target.value as IssueType)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <option>Bug</option>
            <option>Risk</option>
            <option>Security</option>
            <option>Blocker</option>
          </select>
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value as IssueSeverity)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <select
            value={linkedTaskKey}
            onChange={(e) => setLinkedTaskKey(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <option value="">No linked task</option>
            {tasks.map((t) => (
              <option key={t.id} value={t.key}>
                {t.key} — {t.title}
              </option>
            ))}
          </select>
        </div>
        <textarea
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Reproduction steps or mitigation plan..."
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold">
            Log Item
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function NewExpenseModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (payload: { title: string; category: string; amount: number }) => void;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Cloud/Infrastructure');
  const [amount, setAmount] = useState('');

  return (
    <ModalShell title="Log Project Expense" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const num = Number(amount);
          if (title.trim() && num > 0) onCreate({ title: title.trim(), category, amount: num });
        }}
        className="space-y-3 text-xs"
      >
        <input
          required
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Expense description *"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <option>Engineering</option>
            <option>Cloud/Infrastructure</option>
            <option>Design</option>
            <option>Software Licenses</option>
            <option>Contingency</option>
          </select>
          <input
            required
            type="number"
            min={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount ($)"
            className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
            Submit Expense
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function NewRuleModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (payload: { name: string; trigger: string; action: string }) => void;
}) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('When Task moves to Done');
  const [action, setAction] = useState('Mark all subtasks complete');

  return (
    <ModalShell title="Create Automation Rule" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onCreate({ name: name.trim(), trigger: trigger.trim(), action: action.trim() });
        }}
        className="space-y-3 text-xs"
      >
        <input
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Rule name *"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <input
          value={trigger}
          onChange={(e) => setTrigger(e.target.value)}
          placeholder="Trigger (IF...)"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <input
          value={action}
          onChange={(e) => setAction(e.target.value)}
          placeholder="Action (THEN...)"
          className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 outline-none"
        />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-slate-500">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
            Save Rule
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
