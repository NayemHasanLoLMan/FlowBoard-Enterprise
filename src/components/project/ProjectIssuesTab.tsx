import { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Search, ShieldAlert, Trash2 } from 'lucide-react';
import type { Issue, IssueSeverity, IssueStatus, IssueType, Permissions, Project, User } from '../../types';
import { formatRelativeTime } from '../../utils/dates';
import { PageHeader } from '../common/UIPrimitives';

interface ProjectIssuesTabProps {
  project: Project;
  users: User[];
  perms: Permissions;
  onNewIssue: () => void;
  onUpdateStatus: (issueId: string, status: IssueStatus) => void;
  onDeleteIssue: (issueId: string) => void;
  onOpenTaskByKey: (taskKey: string) => void;
}

const TYPE_BADGE: Record<IssueType, string> = {
  Bug: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  Risk: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  Security: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
  Blocker: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40',
};

const SEV_BADGE: Record<IssueSeverity, string> = {
  critical: 'bg-rose-600 text-white',
  high: 'bg-amber-500 text-white',
  medium: 'bg-indigo-500 text-white',
  low: 'bg-slate-400 text-white',
};

export function ProjectIssuesTab({
  project,
  users,
  perms,
  onNewIssue,
  onUpdateStatus,
  onDeleteIssue,
  onOpenTaskByKey,
}: ProjectIssuesTabProps) {
  const [typeFilter, setTypeFilter] = useState<'All' | IssueType>('All');
  const [sevFilter, setSevFilter] = useState<'All' | IssueSeverity>('All');
  const [search, setSearch] = useState('');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return project.issues.filter((i) => {
      if (typeFilter !== 'All' && i.type !== typeFilter) return false;
      if (sevFilter !== 'All' && i.severity !== sevFilter) return false;
      if (q && !i.title.toLowerCase().includes(q) && !i.key.toLowerCase().includes(q) && !i.notes.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [project.issues, typeFilter, sevFilter, search]);

  return (
    <div className="p-6 lg:p-8 max-w-[1440px] mx-auto space-y-6">
      <PageHeader
        kicker={`${project.key} • RAID register`}
        title={`Issues & risks (${project.issues.length})`}
        subtitle="Track bugs, delivery risks, security findings, and blockers with likelihood × impact scoring"
        actions={
          perms.canEditTasks ? (
            <button
              type="button"
              onClick={onNewIssue}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-medium transition-[background-color,transform]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Log issue / risk
            </button>
          ) : undefined
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', 'Bug', 'Risk', 'Security', 'Blocker'] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={typeFilter === t}
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                typeFilter === t
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              aria-label="Search issues and risks"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issues..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs w-40"
            />
          </div>
          <select
            aria-label="Filter by severity"
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value as 'All' | IssueSeverity)}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="All">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          {perms.canManageIssues && (
            <button
              type="button"
              onClick={onNewIssue}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Report Issue / Risk
            </button>
          )}
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">No matching issues or RAID risks in this project.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((i: Issue) => {
              const owner = userMap.get(i.assigneeId);
              const riskScore = (i.likelihood || 3) * (i.impact || 3);
              const restrictedResolve = (i.type === 'Security' || i.type === 'Blocker') && !perms.canResolveSecurityIssues;
              return (
                <div key={i.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-mono text-slate-400">{i.key}</span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${TYPE_BADGE[i.type]}`}>
                        {i.type}
                      </span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${SEV_BADGE[i.severity]}`}>
                        {i.severity}
                      </span>
                      <span
                        title={`Likelihood ${i.likelihood}/5 × Impact ${i.impact}/5`}
                        className={`inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded ${
                          riskScore >= 15
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            : riskScore >= 9
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {i.type === 'Security' ? <ShieldAlert className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                        RAID {riskScore}/25
                      </span>
                      {i.linkedTaskKey && (
                        <button
                          type="button"
                          onClick={() => onOpenTaskByKey(i.linkedTaskKey)}
                          className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 hover:underline"
                        >
                          #{i.linkedTaskKey}
                        </button>
                      )}
                    </div>
                    <div className="text-sm font-semibold">{i.title}</div>
                    {i.mitigationPlan && (
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-500">Mitigation:</span> {i.mitigationPlan}
                      </div>
                    )}
                    {i.notes && <div className="text-xs text-slate-500">{i.notes}</div>}
                    <div className="text-[11px] text-slate-400">
                      Logged {formatRelativeTime(i.createdAt)} • Owner: {owner?.name || 'Unassigned'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Status for ${i.key}`}
                      disabled={!perms.canManageIssues}
                      value={i.status}
                      onChange={(e) => onUpdateStatus(i.id, e.target.value as IssueStatus)}
                      className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-60"
                    >
                      <option value="Open">Open</option>
                      <option value="Investigating">Investigating</option>
                      <option value="Mitigated">Mitigated</option>
                      <option value="Resolved" disabled={restrictedResolve}>
                        Resolved {restrictedResolve ? '(PM/Admin only)' : ''}
                      </option>
                    </select>
                    {perms.canDeleteTask && (
                      <button
                        type="button"
                        onClick={() => onDeleteIssue(i.id)}
                        aria-label={`Delete ${i.key}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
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
  );
}
