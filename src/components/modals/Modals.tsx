import React, { useId, useState } from 'react';
import type {
  AutomationActionType,
  AutomationConditionField,
  AutomationRule,
  AutomationTrigger,
  Issue,
  PriorityId,
  Project,
  RecurrenceFrequency,
  Task,
  TaskIssueType,
  TaskTemplate,
  User,
} from '../../types';
import { diffCalendarDays, relDate } from '../../utils/dates';
import { ModalShell } from '../common/ModalShell';

interface NewTaskModalProps {
  project: Project;
  users: User[];
  defaultCol: string | null;
  onClose: () => void;
  onCreate: (task: {
    title: string;
    description: string;
    columnId: string;
    issueType: TaskIssueType;
    epicId?: string;
    sprintId?: string;
    priority: PriorityId;
    assigneeId: string;
    startDate: string;
    dueDate: string;
    storyPoints: number;
    tags: string[];
    recurrence?: { frequency: RecurrenceFrequency };
    subtasks?: Array<{ id: string; text: string; done: boolean }>;
  }) => void | Promise<boolean | void>;
  onSaveTemplate?: (tpl: Omit<TaskTemplate, 'id'>) => Promise<void>;
}

export function NewTaskModal({ project, users, defaultCol, onClose, onCreate, onSaveTemplate }: NewTaskModalProps) {
  const assignableUsers = users.filter((u) => u.role !== 'viewer');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState(defaultCol || project.columns[0]?.id || '');
  const [issueType, setIssueType] = useState<TaskIssueType>('task');
  const [epicId, setEpicId] = useState<string>('');
  const [sprintId, setSprintId] = useState<string>(project.sprints.find((s) => s.status === 'active')?.id || '');
  const [priority, setPriority] = useState<PriorityId>('medium');
  const [assigneeId, setAssigneeId] = useState(assignableUsers[0]?.id || users[0]?.id || '');
  const [startDate, setStartDate] = useState(relDate(0));
  const [dueDate, setDueDate] = useState(relDate(7));
  const [storyPoints, setStoryPoints] = useState(3);
  const [tagsText, setTagsText] = useState('');
  const [recurrence, setRecurrence] = useState<'' | RecurrenceFrequency>('');
  const [templateSubtasks, setTemplateSubtasks] = useState<string[]>([]);
  const [saveAsTemplateName, setSaveAsTemplateName] = useState('');
  const [showMore, setShowMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const applyTemplate = (tplId: string) => {
    const tpl = (project.taskTemplates || []).find((t) => t.id === tplId);
    if (!tpl) return;
    if (!title.trim()) setTitle(tpl.name);
    setDescription(tpl.description);
    setIssueType(tpl.issueType);
    setPriority(tpl.priority);
    setStoryPoints(tpl.storyPoints);
    setTagsText(tpl.tags.join(', '));
    setTemplateSubtasks(tpl.subtasks || []);
    setShowMore(true);
  };

  const ids = {
    title: useId(),
    desc: useId(),
    col: useId(),
    type: useId(),
    priority: useId(),
    assignee: useId(),
    start: useId(),
    due: useId(),
    points: useId(),
    epic: useId(),
    sprint: useId(),
    tags: useId(),
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!title.trim()) {
      setError('Task title is required.');
      return;
    }
    if (diffCalendarDays(startDate, dueDate) < 0) {
      setError('Due date cannot be earlier than start date.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const parsedTags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const clampedPoints = Math.max(0, Math.min(100, Number(storyPoints) || 0));
      if (saveAsTemplateName.trim() && onSaveTemplate) {
        await onSaveTemplate({
          name: saveAsTemplateName.trim(),
          issueType,
          priority,
          storyPoints: clampedPoints,
          description: description.trim(),
          tags: parsedTags,
          subtasks: templateSubtasks,
        });
      }
      await onCreate({
        title: title.trim(),
        description: description.trim(),
        columnId,
        issueType,
        epicId: epicId || undefined,
        sprintId: sprintId || undefined,
        priority,
        assigneeId,
        startDate,
        dueDate,
        storyPoints: clampedPoints,
        tags: parsedTags,
        recurrence: recurrence ? { frequency: recurrence } : undefined,
        subtasks:
          templateSubtasks.length > 0
            ? templateSubtasks.map((text, idx) => ({ id: `sub-tpl-${Date.now()}-${idx}`, text, done: false }))
            : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell title={`Create Task in ${project.name}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-500 text-xs font-medium">{error}</div>}
        {(project.taskTemplates || []).length > 0 && (
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="tpl-select" className="font-medium text-slate-500 shrink-0">
              Template:
            </label>
            <select
              id="tpl-select"
              defaultValue=""
              onChange={(e) => applyTemplate(e.target.value)}
              className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            >
              <option value="">Choose a reusable template...</option>
              {(project.taskTemplates || []).map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.issueType}, {tpl.storyPoints}pt)
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor={ids.title} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Title</label>
          <input
            id={ids.title}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Implement OAuth token refresh"
            className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
          />
        </div>
        <div>
          <label htmlFor={ids.desc} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Description</label>
          <textarea
            id={ids.desc}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Acceptance criteria or key context (optional)..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.col} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Status</label>
            <select
              id={ids.col}
              value={columnId}
              onChange={(e) => setColumnId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            >
              {project.columns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.priority} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Priority</label>
            <select
              id={ids.priority}
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityId)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.assignee} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Assignee</label>
            <select
              id={ids.assignee}
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            >
              {assignableUsers.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.due} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Due Date</label>
            <input
              id={ids.due}
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
            />
          </div>
        </div>

        {/* Progressive Disclosure: Optional Agile & Metadata Fields */}
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={showMore}
            onClick={() => setShowMore((v) => !v)}
            className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            {showMore ? 'Hide additional details' : '+ More options (sprint, epic, type, points, tags)'}
          </button>
          <div className="fb-collapse" data-open={showMore}>
            <div className="fb-collapse-inner">
              <div className="grid grid-cols-2 gap-3 pt-3">
                <div>
                  <label htmlFor={ids.type} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Work Item Type</label>
                  <select
                    id={ids.type}
                    value={issueType}
                    onChange={(e) => setIssueType(e.target.value as TaskIssueType)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="task">Task</option>
                    <option value="story">User Story</option>
                    <option value="bug">Bug</option>
                    <option value="epic">Epic</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={ids.start} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Start Date</label>
                  <input
                    id={ids.start}
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor={ids.sprint} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Sprint</label>
                  <select
                    id={ids.sprint}
                    value={sprintId}
                    onChange={(e) => setSprintId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="">Backlog (No Sprint)</option>
                    {project.sprints.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={ids.epic} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Epic</label>
                  <select
                    id={ids.epic}
                    value={epicId}
                    onChange={(e) => setEpicId(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="">No Epic</option>
                    {project.epics.map((ep) => (
                      <option key={ep.id} value={ep.id}>{ep.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={ids.points} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Story Points</label>
                  <input
                    id={ids.points}
                    type="number"
                    min={0}
                    max={100}
                    value={storyPoints}
                    onChange={(e) => setStoryPoints(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor={ids.tags} className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">Tags (comma-separated)</label>
                  <input
                    id={ids.tags}
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="Backend, Security"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="task-recurrence" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Repeat on completion
                  </label>
                  <select
                    id="task-recurrence"
                    value={recurrence}
                    onChange={(e) => setRecurrence(e.target.value as '' | RecurrenceFrequency)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                  >
                    <option value="">Does not repeat</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Every 2 weeks</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>
                {onSaveTemplate && (
                  <div>
                    <label htmlFor="save-template-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Save as template (optional)
                    </label>
                    <input
                      id="save-template-name"
                      value={saveAsTemplateName}
                      onChange={(e) => setSaveAsTemplateName(e.target.value)}
                      placeholder="e.g. Weekly Security Audit"
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" onClick={onClose} className="fb-btn-glass">
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="fb-btn-primary disabled:opacity-50">
            {submitting ? 'Creating…' : 'Create Task'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface NewProjectModalProps {
  existingKeys: string[];
  onClose: () => void;
  onCreate: (p: {
    name: string;
    key: string;
    color: string;
    currency: 'USD' | 'EUR' | 'GBP' | 'CAD';
    totalBudget: number;
    charter: string;
    template: 'software' | 'client' | 'blank';
  }) => void;
}

export function NewProjectModal({ existingKeys, onClose, onCreate }: NewProjectModalProps) {
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [color, setColor] = useState('#6366f1');
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP' | 'CAD'>('USD');
  const [template, setTemplate] = useState<'software' | 'client' | 'blank'>('software');
  const [totalBudget, setTotalBudget] = useState('100000');
  const [charter, setCharter] = useState('');
  const [error, setError] = useState('');

  const ids = { name: useId(), key: useId(), budget: useId(), currency: useId(), template: useId(), charter: useId() };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = key.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!name.trim()) {
      setError('Project name is required.');
      return;
    }
    if (!/^[A-Z0-9]{2,6}$/.test(cleanKey)) {
      setError('Project key must be 2–6 uppercase letters or numbers.');
      return;
    }
    if (existingKeys.includes(cleanKey)) {
      setError(`Key "${cleanKey}" is already in use.`);
      return;
    }
    const parsedBudget = totalBudget.trim() === '' ? 0 : Math.max(0, Number(totalBudget));
    if (!Number.isFinite(parsedBudget)) {
      setError('Enter a valid numeric budget.');
      return;
    }
    setError('');
    onCreate({
      name: name.trim(),
      key: cleanKey,
      color,
      currency,
      totalBudget: parsedBudget,
      charter: charter.trim() || 'Enterprise delivery initiative.',
      template,
    });
  };

  return (
    <ModalShell title="Create New Enterprise Project" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {error && <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-600 text-xs font-medium">{error}</div>}
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label htmlFor={ids.name} className="block text-xs font-semibold text-slate-500 mb-1">Project Name</label>
            <input
              id={ids.name}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Cloud Data Lake v3"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>
          <div>
            <label htmlFor={ids.key} className="block text-xs font-semibold text-slate-500 mb-1">Key (2–6 chars)</label>
            <input
              id={ids.key}
              required
              maxLength={6}
              value={key}
              onChange={(e) => setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="CDL"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono uppercase"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.budget} className="block text-xs font-semibold text-slate-500 mb-1">Total Budget (0 allowed)</label>
            <input
              id={ids.budget}
              type="number"
              min={0}
              step="100"
              value={totalBudget}
              onChange={(e) => setTotalBudget(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>
          <div>
            <label htmlFor={ids.currency} className="block text-xs font-semibold text-slate-500 mb-1">Currency</label>
            <select
              id={ids.currency}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as 'USD' | 'EUR' | 'GBP' | 'CAD')}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
              <option value="CAD">CAD ($)</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={ids.template} className="block text-xs font-semibold text-slate-500 mb-1">Starter Template</label>
          <select
            id={ids.template}
            value={template}
            onChange={(e) => setTemplate(e.target.value as 'software' | 'client' | 'blank')}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="software">Software Sprint (Starter Sprint 1 + REQ-01 + Architecture Brief)</option>
            <option value="client">Client Delivery (Discovery Sprint + Scope Sign-off REQ-01 + Brief)</option>
            <option value="blank">Blank Project (Columns only)</option>
          </select>
        </div>
        <div>
          <span className="block text-xs font-semibold text-slate-500 mb-1">Project Color</span>
          <div className="flex items-center gap-2">
            {['#6366f1', '#0ea5e9', '#10b981', '#f43f5e', '#f59e0b', '#8b5cf6'].map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Select color ${c}`}
                onClick={() => setColor(c)}
                className={`w-6 h-6 rounded-full ${color === c ? 'ring-2 ring-offset-2 ring-slate-900 dark:ring-white' : ''}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
        <div>
          <label htmlFor={ids.charter} className="block text-xs font-semibold text-slate-500 mb-1">Project Charter</label>
          <textarea
            id={ids.charter}
            value={charter}
            onChange={(e) => setCharter(e.target.value)}
            rows={3}
            placeholder="Goals, business objectives, and scope..."
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">
            Cancel
          </button>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">
            Create Project
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface NewIssueModalProps {
  users: User[];
  tasks: Task[];
  onClose: () => void;
  onCreate: (iss: {
    title: string;
    type: Issue['type'];
    severity: Issue['severity'];
    assigneeId: string;
    linkedTaskKey: string;
    likelihood: 1 | 2 | 3 | 4 | 5;
    impact: 1 | 2 | 3 | 4 | 5;
    mitigationPlan: string;
    notes: string;
  }) => void;
}

export function NewIssueModal({ users, tasks, onClose, onCreate }: NewIssueModalProps) {
  const assignable = users.filter((u) => u.role !== 'viewer');
  const [title, setTitle] = useState('');
  const [type, setType] = useState<Issue['type']>('Bug');
  const [severity, setSeverity] = useState<Issue['severity']>('high');
  const [assigneeId, setAssigneeId] = useState(assignable[0]?.id || users[0]?.id || '');
  const [linkedTaskKey, setLinkedTaskKey] = useState('');
  const [likelihood, setLikelihood] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [impact, setImpact] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [mitigationPlan, setMitigationPlan] = useState('');
  const [notes, setNotes] = useState('');

  const ids = {
    title: useId(),
    type: useId(),
    sev: useId(),
    assignee: useId(),
    task: useId(),
    like: useId(),
    imp: useId(),
    mit: useId(),
    notes: useId(),
  };

  return (
    <ModalShell title="Report Issue or RAID Risk" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          onCreate({
            title: title.trim(),
            type,
            severity,
            assigneeId,
            linkedTaskKey,
            likelihood,
            impact,
            mitigationPlan: mitigationPlan.trim(),
            notes: notes.trim(),
          });
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor={ids.title} className="block text-xs font-semibold text-slate-500 mb-1">Summary</label>
          <input
            id={ids.title}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Issue or risk description..."
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.type} className="block text-xs font-semibold text-slate-500 mb-1">Category</label>
            <select
              id={ids.type}
              value={type}
              onChange={(e) => setType(e.target.value as Issue['type'])}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option value="Bug">Bug</option>
              <option value="Risk">Risk</option>
              <option value="Security">Security</option>
              <option value="Blocker">Blocker</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.sev} className="block text-xs font-semibold text-slate-500 mb-1">Severity</label>
            <select
              id={ids.sev}
              value={severity}
              onChange={(e) => setSeverity(e.target.value as Issue['severity'])}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.like} className="block text-xs font-semibold text-slate-500 mb-1">Likelihood (1–5)</label>
            <select
              id={ids.like}
              value={likelihood}
              onChange={(e) => setLikelihood(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={ids.imp} className="block text-xs font-semibold text-slate-500 mb-1">Impact (1–5)</label>
            <select
              id={ids.imp}
              value={impact}
              onChange={(e) => setImpact(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={ids.assignee} className="block text-xs font-semibold text-slate-500 mb-1">Owner</label>
            <select
              id={ids.assignee}
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              {assignable.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={ids.task} className="block text-xs font-semibold text-slate-500 mb-1">Linked Task</label>
            <select
              id={ids.task}
              value={linkedTaskKey}
              onChange={(e) => setLinkedTaskKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option value="">None</option>
              {tasks.map((t) => <option key={t.id} value={t.key}>{t.key} — {t.title}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor={ids.mit} className="block text-xs font-semibold text-slate-500 mb-1">Mitigation Plan</label>
          <input
            id={ids.mit}
            value={mitigationPlan}
            onChange={(e) => setMitigationPlan(e.target.value)}
            placeholder="Contingency or remediation steps..."
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <div>
          <label htmlFor={ids.notes} className="block text-xs font-semibold text-slate-500 mb-1">Notes</label>
          <textarea
            id={ids.notes}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            placeholder="Root cause, evidence, or impact notes..."
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">Submit</button>
        </div>
      </form>
    </ModalShell>
  );
}

interface NewExpenseModalProps {
  currency: string;
  onClose: () => void;
  onCreate: (exp: { title: string; category: string; amount: number; capex: boolean }) => void;
}

export function NewExpenseModal({ currency, onClose, onCreate }: NewExpenseModalProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Infrastructure');
  const [amount, setAmount] = useState('');
  const [capex, setCapex] = useState(false);
  const [error, setError] = useState('');

  const ids = { title: useId(), cat: useId(), amt: useId(), capex: useId() };

  return (
    <ModalShell title="Submit Project Expense" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const num = parseFloat(amount);
          if (!title.trim()) {
            setError('Expense description is required.');
            return;
          }
          if (!Number.isFinite(num) || num <= 0) {
            setError('Amount must be greater than 0.');
            return;
          }
          setError('');
          onCreate({ title: title.trim(), category, amount: Math.round(num * 100) / 100, capex });
        }}
        className="space-y-3"
      >
        {error && <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-600 text-xs font-medium">{error}</div>}
        <div>
          <label htmlFor={ids.title} className="block text-xs font-semibold text-slate-500 mb-1">Description</label>
          <input
            id={ids.title}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Datadog APM Annual License"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={ids.cat} className="block text-xs font-semibold text-slate-500 mb-1">Category</label>
            <select
              id={ids.cat}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            >
              <option>Infrastructure</option>
              <option>Cloud Compute</option>
              <option>Software</option>
              <option>Security</option>
              <option>Hardware</option>
              <option>Vendor / Contractor</option>
            </select>
          </div>
          <div>
            <label htmlFor={ids.amt} className="block text-xs font-semibold text-slate-500 mb-1">Amount ({currency})</label>
            <input
              id={ids.amt}
              type="number"
              required
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="1250.50"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>
        </div>
        <label htmlFor={ids.capex} className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
          <input id={ids.capex} type="checkbox" checked={capex} onChange={(e) => setCapex(e.target.checked)} className="rounded accent-indigo-600" />
          Capital Expenditure (CapEx)
        </label>
        <p className="text-xs text-slate-400">
          Separation of duties: newly submitted expenses enter Pending status for approval by another Admin or PM.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">Submit Expense</button>
        </div>
      </form>
    </ModalShell>
  );
}

interface NewRuleModalProps {
  users: User[];
  onClose: () => void;
  onCreate: (rule: {
    name: string;
    trigger: AutomationTrigger;
    conditions: AutomationRule['conditions'];
    actions: AutomationRule['actions'];
  }) => void;
}

export function NewRuleModal({ users, onClose, onCreate }: NewRuleModalProps) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<AutomationTrigger>('task_moved');
  const [useCondition, setUseCondition] = useState(true);
  const [condField, setCondField] = useState<AutomationConditionField>('column_category');
  const [condOp, setCondOp] = useState<'eq' | 'neq' | 'gt' | 'contains'>('eq');
  const [condValue, setCondValue] = useState('done');
  const [actionType, setActionType] = useState<AutomationActionType>('complete_subtasks');
  const [actionValue, setActionValue] = useState('');

  const ids = { name: useId(), trig: useId(), field: useId(), op: useId(), cval: useId(), act: useId(), aval: useId() };

  const needsActionValue =
    actionType === 'set_priority' ||
    actionType === 'assign_user' ||
    actionType === 'set_project_health' ||
    actionType === 'add_task_comment' ||
    actionType === 'notify_leads' ||
    actionType === 'webhook';

  return (
    <ModalShell title="Create Structured Automation Rule" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onCreate({
            name: name.trim(),
            trigger,
            conditions:
              useCondition && condValue.trim()
                ? [{ field: condField, operator: condOp, value: condValue.trim() }]
                : [],
            actions: [{ type: actionType, value: actionValue.trim() || undefined }],
          });
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor={ids.name} className="block text-xs font-semibold text-slate-500 mb-1">Rule Name</label>
          <input
            id={ids.name}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Escalate Urgent Security Bugs"
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>

        <div>
          <label htmlFor={ids.trig} className="block text-xs font-semibold text-slate-500 mb-1">WHEN (Event Trigger)</label>
          <select
            id={ids.trig}
            value={trigger}
            onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="task_moved">Task moved across columns</option>
            <option value="task_created">New task created</option>
            <option value="issue_created">Issue or risk logged</option>
            <option value="expense_approved">Expense approved</option>
            <option value="time_logged">Time logged on task</option>
            <option value="pr_merged">Pull Request merged</option>
          </select>
        </div>

        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={useCondition} onChange={(e) => setUseCondition(e.target.checked)} className="rounded accent-indigo-600" />
            IF Condition Matches
          </label>
          {useCondition && (
            <div className="grid grid-cols-3 gap-2">
              <select
                id={ids.field}
                aria-label="Condition field"
                value={condField}
                onChange={(e) => setCondField(e.target.value as AutomationConditionField)}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="column_category">Column Category</option>
                <option value="priority">Task Priority</option>
                <option value="severity">Issue Severity</option>
                <option value="issue_type">Issue Type</option>
                <option value="has_tag">Has Tag</option>
                <option value="burn_rate_gt">Budget Burn %</option>
              </select>
              <select
                id={ids.op}
                aria-label="Condition operator"
                value={condOp}
                onChange={(e) => setCondOp(e.target.value as 'eq' | 'neq' | 'gt' | 'contains')}
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                <option value="eq">equals</option>
                <option value="neq">not equals</option>
                <option value="contains">contains</option>
                <option value="gt">greater than</option>
              </select>
              <input
                id={ids.cval}
                aria-label="Condition value"
                value={condValue}
                onChange={(e) => setCondValue(e.target.value)}
                placeholder="done / critical / 85"
                className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor={ids.act} className="block text-xs font-semibold text-slate-500">THEN (Execute Action)</label>
          <select
            id={ids.act}
            value={actionType}
            onChange={(e) => {
              const nextType = e.target.value as AutomationActionType;
              setActionType(nextType);
              setActionValue(nextType === 'set_project_health' ? 'at-risk' : nextType === 'set_priority' ? 'urgent' : '');
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          >
            <option value="complete_subtasks">Auto-complete all open subtasks</option>
            <option value="move_linked_task_done">Move linked task to Done</option>
            <option value="set_priority">Set task priority</option>
            <option value="assign_user">Assign to user</option>
            <option value="set_project_health">Set project health</option>
            <option value="create_followup_task">Create follow-up task</option>
            <option value="add_task_comment">Post automated task comment</option>
            <option value="notify_leads">Notify project leads</option>
            <option value="webhook">Dispatch outbound webhook</option>
          </select>

          {needsActionValue && (
            <div>
              <label htmlFor={ids.aval} className="block text-xs font-semibold text-slate-500 mb-1">Action Parameter</label>
              {actionType === 'assign_user' ? (
                <select
                  id={ids.aval}
                  value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value="">Select user...</option>
                  {users.filter((u) => u.role !== 'viewer').map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              ) : actionType === 'set_project_health' ? (
                <select
                  id={ids.aval}
                  value={actionValue || 'at-risk'}
                  onChange={(e) => setActionValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value="on-track">On Track</option>
                  <option value="at-risk">At Risk</option>
                  <option value="off-track">Off Track</option>
                </select>
              ) : actionType === 'set_priority' ? (
                <select
                  id={ids.aval}
                  value={actionValue || 'urgent'}
                  onChange={(e) => setActionValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                >
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              ) : (
                <input
                  id={ids.aval}
                  value={actionValue}
                  onChange={(e) => setActionValue(e.target.value)}
                  placeholder={actionType === 'webhook' ? 'https://hooks.slack.com/...' : 'Notification or comment message...'}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700">Cancel</button>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white">Create Rule</button>
        </div>
      </form>
    </ModalShell>
  );
}
