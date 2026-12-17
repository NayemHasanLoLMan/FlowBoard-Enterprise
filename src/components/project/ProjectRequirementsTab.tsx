import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  GitPullRequestDraft,
  Paperclip,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { PRIORITY_META } from '../../constants/rbac';
import type {
  ChangeRequestStatus,
  Permissions,
  PriorityId,
  Project,
  Requirement,
  RequirementStatus,
  RequirementType,
  User,
} from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { analyzeRequirementChangeImpact } from '../../utils/delivery';
import { isDoneColumnId } from '../../utils/financials';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectRequirementsTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  focusedId?: string | null;
  onCreateRequirement: (payload: {
    title: string;
    statement: string;
    type: RequirementType;
    priority: PriorityId;
    epicId?: string;
    sprintId?: string;
    acceptanceCriteria: string[];
  }) => Promise<void>;
  onUpdateRequirement: (
    reqId: string,
    patch: Partial<{
      status: RequirementStatus;
      acceptanceCriteria: Requirement['acceptanceCriteria'];
      sprintId: string | null;
    }>
  ) => Promise<void>;
  onCreateTaskFromReq: (reqId: string) => Promise<void>;
  onDeleteRequirement: (reqId: string) => void;
  onCreateChangeRequest: (payload: {
    requirementId: string;
    title: string;
    reason: string;
    proposedDeltaPoints: number;
  }) => Promise<void>;
  onUpdateChangeRequest: (crId: string, status: ChangeRequestStatus) => Promise<void>;
  onOpenTask: (taskId: string) => void;
}

const STATUS_BADGE: Record<RequirementStatus, string> = {
  draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  in_review: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300',
  approved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
  in_sprint: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300',
  done: 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300',
};

const TYPE_LABEL: Record<RequirementType, string> = {
  functional: 'Functional',
  non_functional: 'Non-Functional',
  constraint: 'Constraint',
};

export function ProjectRequirementsTab({
  project,
  users,
  perms,
  focusedId,
  onCreateRequirement,
  onUpdateRequirement,
  onCreateTaskFromReq,
  onDeleteRequirement,
  onCreateChangeRequest,
  onUpdateChangeRequest,
  onOpenTask,
}: ProjectRequirementsTabProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | RequirementType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RequirementStatus>('all');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(focusedId === '__new__' && perms.canManageRequirements);

  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [type, setType] = useState<RequirementType>('functional');
  const [priority, setPriority] = useState<PriorityId>('high');
  const [sprintId, setSprintId] = useState(project.sprints.find((s) => s.status === 'active')?.id || '');
  const [epicId, setEpicId] = useState('');
  const [criteriaText, setCriteriaText] = useState('');

  const [newCriterionByReq, setNewCriterionByReq] = useState<Record<string, string>>({});
  const [impactReqId, setImpactReqId] = useState<string | null>(null);
  const [crTitle, setCrTitle] = useState('');
  const [crReason, setCrReason] = useState('');
  const [crDeltaPts, setCrDeltaPts] = useState(3);

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const taskMap = useMemo(() => new Map(project.tasks.map((t) => [t.id, t])), [project.tasks]);
  const fileMap = useMemo(() => new Map((project.files || []).map((f) => [f.id, f])), [project.files]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (project.requirements || []).filter((r) => {
      if (typeFilter !== 'all' && r.type !== typeFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q && !r.title.toLowerCase().includes(q) && !r.key.toLowerCase().includes(q) && !r.statement.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [project.requirements, typeFilter, statusFilter, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !statement.trim()) return;
    const criteria = criteriaText
      .split('\n')
      .map((l) => l.trim().replace(/^[-*]\s*/, ''))
      .filter(Boolean);
    await onCreateRequirement({
      title: title.trim(),
      statement: statement.trim(),
      type,
      priority,
      epicId: epicId || undefined,
      sprintId: sprintId || undefined,
      acceptanceCriteria: criteria,
    });
    setTitle('');
    setStatement('');
    setCriteriaText('');
    setShowCreate(false);
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • Specifications`}
        title={`Requirements (${project.requirements?.length || 0})`}
        subtitle="Traceable specifications with lifecycle sign-off, acceptance criteria checklists, and direct task links"
        actions={
          perms.canManageRequirements ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="fb-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add requirement
            </button>
          ) : undefined
        }
      />

      {/* Create Form */}
      {showCreate && perms.canManageRequirements && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/40 rounded-2xl p-5 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-500 mb-1">Requirement Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Export signed PDF compliance report"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as RequirementType)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="functional">Functional</option>
                <option value="non_functional">Non-Functional</option>
                <option value="constraint">Constraint</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Specification Statement</label>
            <textarea
              required
              rows={2}
              value={statement}
              onChange={(e) => setStatement(e.target.value)}
              placeholder="Clear, unambiguous requirement statement..."
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityId)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Target Sprint</label>
              <select
                value={sprintId}
                onChange={(e) => setSprintId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Unscheduled</option>
                {project.sprints.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-500 mb-1">Epic</label>
              <select
                value={epicId}
                onChange={(e) => setEpicId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">None</option>
                {project.epics.map((ep) => <option key={ep.id} value={ep.id}>{ep.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Acceptance Criteria (one per line)</label>
            <textarea
              rows={3}
              value={criteriaText}
              onChange={(e) => setCriteriaText(e.target.value)}
              placeholder={"Export includes UTC timestamps\nOnly Admin/PM can trigger export"}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold">
              Save Requirement
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'functional', 'non_functional', 'constraint'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={typeFilter === t}
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                typeFilter === t
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {t === 'all' ? 'All Types' : TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              aria-label="Search requirements"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search REQ-ID or spec..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-44"
            />
          </div>
          <select
            aria-label="Filter requirement status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | RequirementStatus)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="in_review">In Review</option>
            <option value="approved">Approved</option>
            <option value="in_sprint">In Sprint</option>
            <option value="done">Done</option>
          </select>
        </div>
      </div>

      {/* Requirement Cards */}
      <div className="space-y-4">
        {filtered.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-400">
            No matching requirements found. Add a specification to establish traceability before sprint execution.
          </div>
        ) : (
          filtered.map((req) => {
            const owner = userMap.get(req.ownerId);
            const approver = req.approvedBy ? userMap.get(req.approvedBy) : undefined;
            const linkedTasks = req.linkedTaskIds.map((id) => taskMap.get(id)).filter((t): t is NonNullable<typeof t> => Boolean(t));
            const linkedFiles = (req.linkedFileIds || []).map((id) => fileMap.get(id)).filter((f): f is NonNullable<typeof f> => Boolean(f));
            const verifiedCount = req.acceptanceCriteria.filter((c) => c.verified).length;
            const isHighlighted = focusedId === req.id;

            return (
              <div
                key={req.id}
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-5 space-y-4 ${
                  isHighlighted
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                        {req.key}
                      </span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {TYPE_LABEL[req.type]}
                      </span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded border ${PRIORITY_META[req.priority].badge}`}>
                        {PRIORITY_META[req.priority].label}
                      </span>
                      <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded ${STATUS_BADGE[req.status]}`}>
                        {req.status.replace('_', ' ')}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">{req.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{req.statement}</p>
                    <div className="text-xs text-slate-400">
                      Owner: {owner?.name || 'Unknown'} • Updated {formatRelativeTime(req.updatedAt)}
                      {approver && ` • Approved by ${approver.name}`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status for ${req.key}`}
                      disabled={!perms.canManageRequirements}
                      value={req.status}
                      onChange={(e) => void onUpdateRequirement(req.id, { status: e.target.value as RequirementStatus })}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                    >
                      <option value="draft">Draft</option>
                      <option value="in_review">In Review</option>
                      <option value="approved" disabled={!perms.canApproveRequirements && req.status !== 'approved'}>
                        Approved {!perms.canApproveRequirements ? '(PM/Admin)' : ''}
                      </option>
                      <option value="in_sprint">In Sprint</option>
                      <option value="done">Done</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setImpactReqId((cur) => (cur === req.id ? null : req.id));
                        setCrTitle('');
                        setCrReason('');
                        setCrDeltaPts(3);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        impactReqId === req.id
                          ? 'bg-amber-50 border-amber-300 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/40 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <GitPullRequestDraft className="w-3.5 h-3.5" aria-hidden="true" />
                      Impact &amp; CR
                    </button>

                    {perms.canEditTasks && (
                      <button
                        type="button"
                        onClick={() => void onCreateTaskFromReq(req.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.5} /> Create task
                      </button>
                    )}

                    {perms.canApproveRequirements && (
                      <button
                        type="button"
                        onClick={() => onDeleteRequirement(req.id)}
                        aria-label={`Delete ${req.key}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Acceptance Criteria Checklist */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      Acceptance Criteria ({verifiedCount}/{req.acceptanceCriteria.length} verified)
                    </span>
                  </div>
                  {req.acceptanceCriteria.map((ac) => (
                    <label key={ac.id} className="flex items-center gap-2.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ac.verified}
                        disabled={!perms.canManageRequirements}
                        onChange={() =>
                          void onUpdateRequirement(req.id, {
                            acceptanceCriteria: req.acceptanceCriteria.map((c) =>
                              c.id === ac.id ? { ...c, verified: !c.verified } : c
                            ),
                          })
                        }
                        className="rounded accent-emerald-600"
                      />
                      <span className={ac.verified ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-200'}>
                        {ac.text}
                      </span>
                    </label>
                  ))}
                  {perms.canManageRequirements && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const val = (newCriterionByReq[req.id] || '').trim();
                        if (!val) return;
                        void onUpdateRequirement(req.id, {
                          acceptanceCriteria: [
                            ...req.acceptanceCriteria,
                            { id: `ac-${Date.now()}`, text: val, verified: false },
                          ],
                        });
                        setNewCriterionByReq((prev) => ({ ...prev, [req.id]: '' }));
                      }}
                      className="flex gap-2 pt-1"
                    >
                      <input
                        aria-label={`Add acceptance criterion for ${req.key}`}
                        value={newCriterionByReq[req.id] || ''}
                        onChange={(e) => setNewCriterionByReq((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder="Add testable acceptance criterion..."
                        className="flex-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                      />
                      <button type="submit" className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold">
                        Add
                      </button>
                    </form>
                  )}
                </div>

                {/* Traceability Links (Tasks + Files) */}
                <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
                  <span className="text-xs font-semibold text-slate-400">Traceability:</span>
                  {linkedTasks.length === 0 ? (
                    <span className="text-xs text-slate-400 italic">No linked tasks yet</span>
                  ) : (
                    linkedTasks.map((t) => {
                      const done = isDoneColumnId(project, t.columnId);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onOpenTask(t.id)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-xs border ${
                            done
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                          }`}
                        >
                          <FileText className="w-3 h-3" />
                          {t.key} {done ? '✓' : ''}
                        </button>
                      );
                    })
                  )}
                  {linkedFiles.map((f) => (
                    <a
                      key={f.id}
                      href={f.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-indigo-600"
                    >
                      <Paperclip className="w-3 h-3" />
                      {f.filename} (v{f.version})
                    </a>
                  ))}
                </div>

                {/* Inline Change-Request Impact Analysis */}
                {impactReqId === req.id && (() => {
                  const preview = analyzeRequirementChangeImpact(project, req.id, users, crDeltaPts, perms.canViewBudget);
                  const riskStyle =
                    preview.riskLevel === 'high'
                      ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                      : preview.riskLevel === 'medium'
                        ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
                  return (
                    <div className="p-4 rounded-xl bg-amber-50/40 dark:bg-amber-500/5 border border-amber-200/80 dark:border-amber-500/25 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <GitPullRequestDraft className="w-4 h-4 text-amber-600" aria-hidden="true" />
                          Change-Request Blast Radius for {req.key}
                        </div>
                        <span className={`px-2 py-0.5 rounded font-bold uppercase border ${riskStyle}`}>
                          {preview.riskLevel} risk
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                          <div className="text-slate-400">Impacted Tasks</div>
                          <div className="font-mono font-bold text-sm mt-0.5">
                            {preview.directTaskIds.length} direct + {preview.downstreamTaskIds.length} downstream
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                          <div className="text-slate-400">Sprints / Releases</div>
                          <div className="font-medium mt-0.5 truncate">
                            {preview.impactedSprintNames.join(', ') || 'None'}
                            {preview.impactedReleaseNames.length > 0 ? ` • ${preview.impactedReleaseNames.join(', ')}` : ''}
                          </div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                          <div className="text-slate-400">Effort Delta</div>
                          <div className="font-mono font-bold text-sm mt-0.5">~{preview.estimatedHoursDelta}h</div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                          <div className="text-slate-400">Est. Cost Impact</div>
                          <div className="font-mono font-bold text-sm mt-0.5">
                            {preview.estimatedCostDelta !== null
                              ? `${project.currency} ${preview.estimatedCostDelta.toLocaleString()}`
                              : 'Restricted'}
                          </div>
                        </div>
                      </div>

                      {preview.openRiskKeys.length > 0 && (
                        <div className="text-rose-600 dark:text-rose-400 font-medium">
                          Open linked RAID risks: {preview.openRiskKeys.join(', ')}
                        </div>
                      )}

                      {perms.canManageRequirements && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!crTitle.trim() || !crReason.trim()) return;
                            await onCreateChangeRequest({
                              requirementId: req.id,
                              title: crTitle.trim(),
                              reason: crReason.trim(),
                              proposedDeltaPoints: crDeltaPts,
                            });
                            setCrTitle('');
                            setCrReason('');
                            setImpactReqId(null);
                          }}
                          className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1"
                        >
                          <input
                            required
                            aria-label="Change request title"
                            value={crTitle}
                            onChange={(e) => setCrTitle(e.target.value)}
                            placeholder="Proposed scope change title..."
                            className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            required
                            aria-label="Change request justification"
                            value={crReason}
                            onChange={(e) => setCrReason(e.target.value)}
                            placeholder="Business reason / client request..."
                            className="sm:col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <input
                            type="number"
                            min={0}
                            max={200}
                            aria-label="Additional story points"
                            value={crDeltaPts}
                            onChange={(e) => setCrDeltaPts(Math.max(0, Number(e.target.value) || 0))}
                            className="sm:col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                            title="Additional story points"
                          />
                          <button
                            type="submit"
                            className="sm:col-span-2 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                          >
                            Log CR
                          </button>
                        </form>
                      )}
                    </div>
                  );
                })()}
              </div>
            );
          })
        )}
      </div>

      {/* Change Request Governance Ledger */}
      {(project.changeRequests || []).length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold flex items-center gap-2 text-slate-900 dark:text-white">
            <GitPullRequestDraft className="w-4 h-4 text-amber-500" aria-hidden="true" />
            Change Request Ledger ({project.changeRequests!.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {project.changeRequests!.map((cr) => {
              const reqRef = (project.requirements || []).find((r) => r.id === cr.requirementId);
              const author = userMap.get(cr.createdBy);
              return (
                <div key={cr.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300">{cr.key}</span>
                      {reqRef && (
                        <span className="font-mono px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
                          {reqRef.key}
                        </span>
                      )}
                      <span className="font-semibold text-slate-900 dark:text-white">{cr.title}</span>
                      <span
                        className={`uppercase font-bold px-1.5 py-0.5 rounded ${
                          cr.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : cr.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                        }`}
                      >
                        {cr.status}
                      </span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400">{cr.reason}</p>
                    <div className="text-slate-400">
                      By {author?.name || 'Unknown'} • {formatRelativeTime(cr.createdAt)} •{' '}
                      {cr.impact.directTaskIds.length + cr.impact.downstreamTaskIds.length} impacted task(s) • +
                      {cr.proposedDeltaPoints} pts (~{cr.impact.estimatedHoursDelta}h
                      {cr.impact.estimatedCostDelta !== null
                        ? `, ${project.currency} ${cr.impact.estimatedCostDelta.toLocaleString()}`
                        : ''}
                      ) • {cr.impact.riskLevel} risk
                    </div>
                  </div>
                  {perms.canApproveRequirements && cr.status === 'proposed' && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void onUpdateChangeRequest(cr.id, 'approved')}
                        className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void onUpdateChangeRequest(cr.id, 'rejected')}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
